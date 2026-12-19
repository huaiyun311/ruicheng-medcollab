from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies.rbac import require_project_access
from app.models.comment import Comment
from app.models.event import Event
from app.models.feedback import Feedback
from app.models.model_version import ModelVersion, VersionStatus
from app.models.project_file import ProjectFile
from app.models.report import Report
from app.models.user import User
from app.models.user_project_mapping import AccessLevel
from app.schemas.workspace import ProjectCommentOut, ProjectEventOut, ProjectFileOut
from app.timeutil import to_utc_iso

router = APIRouter(prefix="/api/v1/projects", tags=["workspace"])


def _version_file_name(version: ModelVersion) -> str:
    return f"3D 模型 v{version.version_number}"


def _version_file_status(status: VersionStatus) -> str:
    return "signed_off" if status == VersionStatus.locked else status.value


@router.get("/{project_id}/files", response_model=List[ProjectFileOut])
def list_project_files(
    project_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_project_access(AccessLevel.read_only)),
):
    native_files = [
        ProjectFileOut(
            item_id=f"file:{file.file_id}",
            source="project_files",
            source_id=file.file_id,
            project_id=file.project_id,
            uploaded_by=file.uploaded_by,
            file_type=file.file_type.value,
            version_number=file.version_number,
            name=file.name,
            file_url=file.file_url,
            hash_value=file.hash_value,
            metadata_json=file.metadata_json,
            status=file.status.value,
            created_at=file.created_at,
        )
        for file in db.query(ProjectFile).filter(
            ProjectFile.project_id == project_id,
            ProjectFile.is_deleted == False,
        ).all()
    ]

    model_files = [
        ProjectFileOut(
            item_id=f"version:{version.version_id}",
            source="model_versions",
            source_id=version.version_id,
            project_id=version.project_id,
            uploaded_by=version.uploader_id,
            file_type="model",
            version_number=version.version_number,
            name=_version_file_name(version),
            file_url=version.file_url,
            hash_value=version.hash_value,
            metadata_json={
                "legacy_version_id": version.version_id,
                "material_id": version.material_id,
                "volume": version.volume,
                "signoff_reason": version.signoff_reason,
                "signed_off_by": version.signed_off_by,
                "signed_off_at": to_utc_iso(version.signed_off_at),
            },
            status=_version_file_status(version.status),
            created_at=version.timestamp,
        )
        for version in db.query(ModelVersion).filter(
            ModelVersion.project_id == project_id,
            ModelVersion.is_deleted == False,
        ).all()
    ]

    report_files = [
        ProjectFileOut(
            item_id=f"report:{report.report_id}",
            source="reports",
            source_id=report.report_id,
            project_id=report.project_id,
            uploaded_by=report.uploader_id,
            file_type="report",
            name=report.name,
            file_url=report.file_url,
            metadata_json={"legacy_report_id": report.report_id, "report_type": report.report_type},
            status="draft",
            created_at=report.created_at,
        )
        for report in db.query(Report).filter(
            Report.project_id == project_id,
            Report.is_deleted == False,
        ).all()
    ]

    return sorted(
        native_files + model_files + report_files,
        key=lambda item: item.created_at or datetime.min,
        reverse=True,
    )


@router.get("/{project_id}/comments", response_model=List[ProjectCommentOut])
def list_project_comments(
    project_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_project_access(AccessLevel.read_only)),
):
    native_comments = [
        ProjectCommentOut(
            item_id=f"comment:{comment.comment_id}",
            source="comments",
            source_id=comment.comment_id,
            project_id=comment.project_id,
            file_id=f"file:{comment.file_id}" if comment.file_id else None,
            author_id=comment.author_id,
            body=comment.body,
            coordinates_json=comment.coordinates_json,
            status=comment.status.value,
            created_at=comment.created_at,
            resolved_at=comment.resolved_at,
        )
        for comment in db.query(Comment).filter(
            Comment.project_id == project_id,
            Comment.is_deleted == False,
        ).all()
    ]

    feedback_rows = (
        db.query(Feedback, ModelVersion)
        .join(ModelVersion, ModelVersion.version_id == Feedback.target_version_id)
        .filter(
            ModelVersion.project_id == project_id,
            ModelVersion.is_deleted == False,
            Feedback.is_deleted == False,
        )
        .all()
    )
    legacy_comments = [
        ProjectCommentOut(
            item_id=f"feedback:{feedback.feedback_id}",
            source="feedbacks",
            source_id=feedback.feedback_id,
            project_id=project_id,
            file_id=f"version:{version.version_id}",
            author_id=feedback.author_id,
            body=feedback.content,
            coordinates_json=feedback.coordinates,
            status="resolved" if feedback.resolved_at else feedback.status.value,
            created_at=feedback.created_at,
            resolved_at=feedback.resolved_at,
        )
        for feedback, version in feedback_rows
    ]

    return native_comments + legacy_comments


@router.get("/{project_id}/events", response_model=List[ProjectEventOut])
def list_project_events(
    project_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(require_project_access(AccessLevel.read_only)),
):
    native_events = db.query(Event).filter(
        Event.project_id == project_id,
    ).order_by(Event.created_at.desc()).all()

    existing_keys = {
        (event.event_type, event.target_type, event.target_id)
        for event in native_events
    }
    synthetic_events = []
    synthetic_id = -1

    def add_synthetic_event(
        *,
        event_type: str,
        target_type: str,
        target_id: int,
        actor_id: Optional[int],
        summary: str,
        created_at: Optional[datetime],
        payload_json: Optional[dict] = None,
    ) -> None:
        nonlocal synthetic_id
        key = (event_type, target_type, target_id)
        if key in existing_keys:
            return
        synthetic_events.append({
            "event_id": synthetic_id,
            "project_id": project_id,
            "actor_id": actor_id,
            "event_type": event_type,
            "target_type": target_type,
            "target_id": target_id,
            "summary": summary,
            "payload_json": payload_json,
            "created_at": created_at or datetime.utcnow(),
        })
        synthetic_id -= 1

    versions = db.query(ModelVersion).filter(
        ModelVersion.project_id == project_id,
        ModelVersion.is_deleted == False,
    ).all()
    for version in versions:
        add_synthetic_event(
            event_type="file.uploaded",
            target_type="model_version",
            target_id=version.version_id,
            actor_id=version.uploader_id,
            summary=f"上傳 3D 模型 v{version.version_number}",
            payload_json={
                "status": version.status.value,
                "hash_value": version.hash_value,
                "volume": version.volume,
            },
            created_at=version.timestamp,
        )
        if version.status == VersionStatus.locked:
            add_synthetic_event(
                event_type="file.signed_off",
                target_type="model_version",
                target_id=version.version_id,
                actor_id=version.signed_off_by,
                summary=f"簽核 3D 模型 v{version.version_number}",
                payload_json={"reason": version.signoff_reason},
                created_at=version.signed_off_at or version.timestamp,
            )

    reports = db.query(Report).filter(
        Report.project_id == project_id,
        Report.is_deleted == False,
    ).all()
    for report in reports:
        add_synthetic_event(
            event_type="report.uploaded",
            target_type="report",
            target_id=report.report_id,
            actor_id=report.uploader_id,
            summary=f"上傳報告：{report.name}",
            payload_json={"report_type": report.report_type},
            created_at=report.created_at,
        )

    feedback_rows = (
        db.query(Feedback, ModelVersion)
        .join(ModelVersion, ModelVersion.version_id == Feedback.target_version_id)
        .filter(
            ModelVersion.project_id == project_id,
            ModelVersion.is_deleted == False,
            Feedback.is_deleted == False,
        )
        .all()
    )
    # 已有「新增回饋」事件的意見不再補一筆，改在原事件上顯示版本與內容，避免同一則意見出現兩次。
    feedback_summaries = {
        feedback.feedback_id: f"v{version.version_number} 醫師回饋：{feedback.content}"
        for feedback, version in feedback_rows
    }
    for feedback, version in feedback_rows:
        if ("comment.created", "feedback", feedback.feedback_id) in existing_keys:
            continue
        add_synthetic_event(
            event_type="feedback.created",
            target_type="feedback",
            target_id=feedback.feedback_id,
            actor_id=feedback.author_id,
            summary=f"v{version.version_number} 醫師回饋：{feedback.content}",
            payload_json={"status": feedback.status.value, "coordinates": feedback.coordinates},
            created_at=feedback.created_at or version.timestamp,
        )

    native_rows = []
    for event in native_events:
        row = ProjectEventOut.model_validate(event)
        if event.event_type == "comment.created" and event.target_type == "feedback":
            row.summary = feedback_summaries.get(event.target_id, row.summary)
        native_rows.append(row)

    return sorted(
        [*native_rows, *(ProjectEventOut(**event) for event in synthetic_events)],
        key=lambda event: event.created_at,
        reverse=True,
    )
