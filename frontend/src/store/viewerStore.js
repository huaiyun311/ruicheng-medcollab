import { create } from 'zustand'

const useViewerStore = create((set) => ({
  clipAxes: {
    x: { enabled: false, constant: 0 },
    y: { enabled: false, constant: 0 },
    z: { enabled: false, constant: 0 },
  },
  clipRange: { min: -60, max: 60, step: 1 },
  annotations: [],
  pendingPoint: null,
  modelRadius: 1,
  focusedAnnotationId: null,

  setClip: (axis, values) =>
    set((s) => ({ clipAxes: { ...s.clipAxes, [axis]: { ...s.clipAxes[axis], ...values } } })),

  setClipRange: (clipRange) => set({ clipRange }),

  setModelRadius: (modelRadius) => set({ modelRadius }),

  setFocusedAnnotationId: (focusedAnnotationId) => set({ focusedAnnotationId }),

  setPendingPoint: (point) => set({ pendingPoint: point }),

  setAnnotations: (annotations) => set({ annotations }),

  addAnnotation: (position, text, id = Date.now(), authorId = null) =>
    set((s) => ({
      annotations: [...s.annotations, { id, position, text, authorId }],
      pendingPoint: null,
    })),

  updateAnnotation: (id, text) =>
    set((s) => ({ annotations: s.annotations.map((a) => (a.id === id ? { ...a, text } : a)) })),

  removeAnnotation: (id) =>
    set((s) => ({ annotations: s.annotations.filter((a) => a.id !== id) })),
}))

export default useViewerStore
