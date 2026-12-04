import { Suspense, useCallback, useEffect, useState, useMemo, useRef, Component } from 'react'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { OrbitControls as ThreeOrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import * as THREE from 'three'
import useViewerStore from '../../store/viewerStore'
import ClipControls from './ClipControls'
import AnnotationPanel from './AnnotationPanel'
import api from '../../api/client'
import { errorText } from '../../utils/errors'

const previousThreeConsoleFunction = THREE.getConsoleFunction?.()
THREE.setConsoleFunction?.((type, message, ...params) => {
  if (type === 'warn' && message === 'THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.') {
    return
  }
  if (previousThreeConsoleFunction) {
    previousThreeConsoleFunction(type, message, ...params)
    return
  }
  const consoleMethod = console[type] || console.log
  consoleMethod(message, ...params)
})

class ViewerErrorBoundary extends Component {
  state = { error: false }

  static getDerivedStateFromError() {
    return { error: true }
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.error) {
      // 切換版本時清掉上一版的錯誤狀態。
      this.setState({ error: false })
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{ display: 'grid', placeItems: 'center', height: '100%', color: '#cbd5e1', fontSize: 13, textAlign: 'center', padding: 24 }}>
          <div>
            <strong style={{ color: '#f8fafc' }}>無法載入 3D 模型</strong>
            <div style={{ marginTop: 6 }}>檔案可能還在處理中，或網路連線中斷。請稍後重新整理。</div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

function STLMesh({ url, controlsRef, canWriteFeedback, onPickPoint, onProgress, onReady }) {
  const loadedGeometry = useLoader(STLLoader, url, undefined, (event) => {
    if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100))
  })
  const { camera } = useThree()
  const { clipAxes, setClipRange, setModelRadius } = useViewerStore()
  const geometry = useMemo(() => {
    const centeredGeometry = loadedGeometry.clone()
    centeredGeometry.center()
    centeredGeometry.computeVertexNormals()
    return centeredGeometry
  }, [loadedGeometry])

  const clippingPlanes = useMemo(() => {
    const planes = []
    if (clipAxes.x.enabled) planes.push(new THREE.Plane(new THREE.Vector3(-1, 0, 0), clipAxes.x.constant))
    if (clipAxes.y.enabled) planes.push(new THREE.Plane(new THREE.Vector3(0, -1, 0), clipAxes.y.constant))
    if (clipAxes.z.enabled) planes.push(new THREE.Plane(new THREE.Vector3(0, 0, -1), clipAxes.z.constant))
    return planes
  }, [clipAxes])

  useEffect(() => {
    return () => geometry.dispose()
  }, [geometry])

  // Three.js camera and controls are external mutable objects; this effect fits the loaded STL into view.
  // eslint-disable-next-line react-hooks/immutability
  useEffect(() => {
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
    const box = geometry.boundingBox
    const sphere = geometry.boundingSphere
    if (!box || !sphere) return

    const size = new THREE.Vector3()
    box.getSize(size)
    const maxSize = Math.max(size.x, size.y, size.z, 1)
    const range = Math.ceil(maxSize * 0.7)
    setClipRange({ min: -range, max: range, step: Math.max(0.1, Math.round(range / 60)) })

    const radius = Math.max(sphere.radius, maxSize * 0.5, 1)
    setModelRadius(radius)
    const distance = radius * 2.2
    /* eslint-disable react-hooks/immutability */
    camera.position.set(distance * 0.9, distance * 0.75, distance)
    camera.near = Math.max(0.01, radius / 100)
    camera.far = radius * 20
    camera.updateProjectionMatrix()
    camera.lookAt(0, 0, 0)
    /* eslint-enable react-hooks/immutability */
    if (controlsRef.current) {
      controlsRef.current.target.set(0, 0, 0)
      controlsRef.current.update()
      controlsRef.current.saveState()
    }
    onReady()
  }, [camera, controlsRef, geometry, setClipRange, setModelRadius, onReady])

  return (
    <mesh geometry={geometry} onClick={(event) => { event.stopPropagation(); if (canWriteFeedback) onPickPoint(event.point) }}>
      <meshStandardMaterial color="#93b4e8" metalness={0.35} roughness={0.42} clippingPlanes={clippingPlanes} side={THREE.DoubleSide} />
    </mesh>
  )
}

function useNumberTexture(label, color) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 128
    const context = canvas.getContext('2d')
    context.fillStyle = color
    context.beginPath()
    context.arc(64, 64, 58, 0, Math.PI * 2)
    context.fill()
    context.lineWidth = 8
    context.strokeStyle = '#ffffff'
    context.stroke()
    context.fillStyle = '#1f1300'
    context.font = 'bold 64px sans-serif'
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    context.fillText(String(label), 64, 68)
    const result = new THREE.CanvasTexture(canvas)
    result.colorSpace = THREE.SRGBColorSpace
    return result
  }, [label, color])
  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

function NumberPin({ position, label, size, color = '#f59e0b', focused = false }) {
  const texture = useNumberTexture(label, color)
  const scale = focused ? size * 1.45 : size
  return (
    <sprite position={[position.x, position.y, position.z]} scale={[scale, scale, scale]} renderOrder={10}>
      <spriteMaterial map={texture} depthTest={false} transparent />
    </sprite>
  )
}

function AnnotationPins() {
  const { annotations, modelRadius, focusedAnnotationId } = useViewerStore()
  const size = Math.max(modelRadius * 0.07, 0.5)
  return annotations.map((annotation, index) => (
    <NumberPin key={annotation.id} position={annotation.position} label={index + 1} size={size} focused={annotation.id === focusedAnnotationId} />
  ))
}

function PendingAnnotationMarker() {
  const { pendingPoint, modelRadius } = useViewerStore()
  if (!pendingPoint) return null
  return <NumberPin position={pendingPoint} label="+" size={Math.max(modelRadius * 0.08, 0.6)} color="#fb923c" />
}

function SceneControls({ controlsRef, mouseButtons }) {
  const { camera, gl } = useThree()
  const controls = useMemo(() => {
    const instance = new ThreeOrbitControls(camera, gl.domElement)
    instance.enableDamping = true
    instance.enablePan = true
    instance.mouseButtons = mouseButtons
    return instance
  }, [camera, gl.domElement, mouseButtons])

  useEffect(() => {
    controlsRef.current = controls
    return () => {
      controlsRef.current = null
      controls.dispose()
    }
  }, [controls, controlsRef])

  useFrameControls(controls)
  return null
}

function useFrameControls(controls) {
  const frame = useThree((state) => state.invalidate)
  useFrame(() => {
    controls.update()
  }, -1)

  useEffect(() => {
    const invalidate = () => frame()
    controls.addEventListener('change', invalidate)
    return () => controls.removeEventListener('change', invalidate)
  }, [controls, frame])
}

function useContainerWidth(ref) {
  const [width, setWidth] = useState(1000)
  useEffect(() => {
    if (!ref.current) return undefined
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [ref])
  return width
}

export default function ModelViewer({ fileUrl, projectId, versionId, canWriteFeedback = true, canModerate = false, currentUserId = null, isLocked = false, isSuperseded = false }) {
  const { setPendingPoint, setAnnotations, updateAnnotation, removeAnnotation, annotations } = useViewerStore()
  const [controlMode, setControlMode] = useState('rotate')
  const [modelUrl, setModelUrl] = useState(null)
  const [urlError, setUrlError] = useState('')
  const [progress, setProgress] = useState(0)
  const [readyUrl, setReadyUrl] = useState(null)
  const [panelChoice, setPanelChoice] = useState({ compact: null, value: null })
  const [actionError, setActionError] = useState('')
  const controlsRef = useRef(null)
  const containerRef = useRef(null)
  const width = useContainerWidth(containerRef)
  const compact = width < 720
  const ready = Boolean(modelUrl) && readyUrl === modelUrl
  const handleReady = useCallback(() => setReadyUrl(modelUrl), [modelUrl])
  // 標註面板在寬螢幕預設展開、窄螢幕預設收合，避免擋住模型；使用者切換過就照使用者的選擇。
  const panel = panelChoice.compact === compact ? panelChoice.value : (compact ? null : 'notes')
  const handlePick = useCallback((point) => setPendingPoint(point), [setPendingPoint])

  const mouseButtons = useMemo(() => (
    controlMode === 'pan'
      ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }
      : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
  ), [controlMode])

  useEffect(() => {
    const request = (!projectId || !versionId)
      ? Promise.resolve({ data: { file_url: fileUrl || null } })
      : api.get(`/projects/${projectId}/versions/${versionId}/file-url`)
    request
      .then((response) => {
        setProgress(0)
        setUrlError('')
        setModelUrl(response.data.file_url)
      })
      .catch((error) => {
        setModelUrl(null)
        setUrlError(errorText(error, '無法取得模型檔案。'))
      })
  }, [fileUrl, projectId, versionId])

  useEffect(() => {
    setPendingPoint(null)
    if (!projectId || !versionId) {
      setAnnotations([])
      return
    }
    api.get(`/projects/${projectId}/versions/${versionId}/feedbacks`)
      .then((response) => {
        setAnnotations(response.data
          .filter((feedback) => feedback.coordinates)
          .map((feedback) => ({
            id: feedback.feedback_id,
            position: feedback.coordinates,
            text: feedback.content,
            authorId: feedback.author_id,
            authorName: feedback.author_name,
            addressed: feedback.status === 'converted',
          })))
      })
      .catch(() => setAnnotations([]))
  }, [projectId, versionId, setAnnotations, setPendingPoint])

  const canEditAnnotation = (annotation) => !isLocked && !annotation.addressed && (canModerate || annotation.authorId === currentUserId)

  const deleteAnnotation = async (feedbackId) => {
    if (!projectId || !versionId) return
    setActionError('')
    try {
      await api.delete(`/projects/${projectId}/versions/${versionId}/feedbacks/${feedbackId}`)
      removeAnnotation(feedbackId)
    } catch (error) {
      setActionError(errorText(error, '刪除失敗。'))
    }
  }

  const saveAnnotation = async (feedbackId, content) => {
    if (!projectId || !versionId) return
    setActionError('')
    try {
      const { data } = await api.put(`/projects/${projectId}/versions/${versionId}/feedbacks/${feedbackId}`, { content })
      updateAnnotation(feedbackId, data.content)
    } catch (error) {
      setActionError(errorText(error, '修改失敗。'))
    }
  }

  const setPanel = (value) => setPanelChoice({ compact, value })
  const togglePanel = (name) => setPanel(panel === name ? null : name)
  const hint = isLocked
    ? '此版本已簽核鎖定，僅供檢視'
    : isSuperseded ? '這是舊版本，已有新版取代；請到最新版本留下意見'
    : canWriteFeedback ? '點選模型表面即可新增標註' : '拖曳旋轉、滾輪縮放'

  return (
    <ViewerErrorBoundary resetKey={modelUrl}>
      <div ref={containerRef} style={{ position: 'relative', width: '100%', height: '100%' }}>
        {(!modelUrl || !ready) && (
          <div style={{ position: 'absolute', inset: 0, zIndex: 5, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
            <div style={{ background: 'rgba(15, 23, 42, 0.88)', border: '1px solid #334155', borderRadius: 10, padding: '16px 20px', color: '#cbd5e1', textAlign: 'center', width: 'min(300px, 80%)' }}>
              {!versionId ? (
                <><strong style={{ color: '#f1f5f9' }}>尚未選擇版本</strong><div style={{ fontSize: 13, marginTop: 6 }}>上傳 STL 後即可在這裡檢視模型。</div></>
              ) : urlError ? (
                <><strong style={{ color: '#fecaca' }}>無法載入模型</strong><div style={{ fontSize: 13, marginTop: 6 }}>{urlError}</div></>
              ) : (
                <>
                  <strong style={{ color: '#f1f5f9' }}>正在載入模型 {progress > 0 ? `${progress}%` : ''}</strong>
                  <div style={{ height: 6, background: '#1e293b', borderRadius: 999, overflow: 'hidden', marginTop: 10 }}>
                    <div style={{ width: `${Math.max(progress, 8)}%`, height: 6, background: '#60a5fa', transition: 'width 0.2s' }} />
                  </div>
                </>
              )}
            </div>
          </div>
        )}
        <Canvas
          camera={{ position: [5, 5, 5], fov: 45 }}
          gl={{ localClippingEnabled: true, antialias: true }}
          dpr={[1, 2]}
          style={{ background: 'radial-gradient(circle at 50% 35%, #1e293b 0%, #0b1220 75%)' }}
        >
          <hemisphereLight args={['#e2e8f0', '#1e293b', 0.9]} />
          <directionalLight position={[10, 14, 8]} intensity={1.4} />
          <directionalLight position={[-10, -6, -8]} intensity={0.45} />
          <SceneControls controlsRef={controlsRef} mouseButtons={mouseButtons} />
          <Suspense fallback={null}>
            {modelUrl ? (
              <STLMesh
                url={modelUrl}
                controlsRef={controlsRef}
                canWriteFeedback={canWriteFeedback}
                onPickPoint={handlePick}
                onProgress={setProgress}
                onReady={handleReady}
              />
            ) : null}
          </Suspense>
          <AnnotationPins />
          {canWriteFeedback && <PendingAnnotationMarker />}
        </Canvas>

        <div style={{ position: 'absolute', top: 12, left: 12, right: 12, zIndex: 6, display: 'flex', flexWrap: 'wrap', gap: 6, pointerEvents: 'none' }}>
          <div style={toolbarStyle}>
            <button type="button" title="左鍵拖曳旋轉模型" onClick={() => setControlMode('rotate')} style={controlButtonStyle(controlMode === 'rotate')}>旋轉</button>
            <button type="button" title="左鍵拖曳平移視角" onClick={() => setControlMode('pan')} style={controlButtonStyle(controlMode === 'pan')}>平移</button>
            <button type="button" title="重設相機" onClick={() => controlsRef.current?.reset()} style={controlButtonStyle(false)}>{compact ? '重設' : '重設視角'}</button>
          </div>
          <div style={toolbarStyle}>
            <button type="button" onClick={() => togglePanel('notes')} style={controlButtonStyle(panel === 'notes')}>標註 {annotations.length}</button>
            <button type="button" onClick={() => togglePanel('clip')} style={controlButtonStyle(panel === 'clip')}>剖面</button>
          </div>
        </div>

        <div style={{ position: 'absolute', left: 12, bottom: 12, zIndex: 6, maxWidth: 'calc(100% - 24px)', color: '#cbd5e1', fontSize: 12, background: 'rgba(15,23,42,0.75)', border: '1px solid #334155', borderRadius: 999, padding: '5px 12px', pointerEvents: 'none' }}>
          {hint}
        </div>

        {panel === 'clip' && <ClipControls compact={compact} onClose={() => setPanel(null)} />}
        {panel === 'notes' && (
          <AnnotationPanel
            compact={compact}
            error={actionError}
            canEdit={canEditAnnotation}
            onDelete={deleteAnnotation}
            onUpdate={saveAnnotation}
            onClose={() => setPanel(null)}
          />
        )}
      </div>
    </ViewerErrorBoundary>
  )
}

const toolbarStyle = {
  display: 'flex',
  gap: 6,
  background: 'rgba(15,23,42,0.9)',
  border: '1px solid #334155',
  borderRadius: 8,
  padding: 6,
  pointerEvents: 'auto',
}

function controlButtonStyle(active) {
  return {
    border: `1px solid ${active ? '#3b82f6' : '#334155'}`,
    background: active ? '#2563eb' : '#0f172a',
    color: '#f8fafc',
    borderRadius: 6,
    padding: '6px 10px',
    cursor: 'pointer',
    fontSize: 12,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  }
}
