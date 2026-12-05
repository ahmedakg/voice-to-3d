import { useCallback, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { createSim, TANGENT_RADIUS, type Sim } from '../lib/force'
import type { IdeaGraph, Role } from '../lib/types'

type Props = {
  graph: IdeaGraph
  focusId: string | null
  onSelect: (id: string | null) => void
  onSettled: (positions: Record<string, { x: number; y: number; z: number }>) => void
  resetSignal: number
  reducedMotion: boolean
}

type Context = {
  renderer: THREE.WebGLRenderer
  labelRenderer: CSS2DRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
}

const ROLE_STYLE: Record<Role, { color: string; size: number; shape: 'sphere' | 'octa' | 'ico' | 'dodeca' | 'box' }> = {
  anchor: { color: '#ffb020', size: 0.66, shape: 'sphere' },
  support: { color: '#35b6ff', size: 0.38, shape: 'sphere' },
  blocker: { color: '#ff6b6b', size: 0.42, shape: 'octa' },
  action: { color: '#3ecf6e', size: 0.38, shape: 'ico' },
  tangent: { color: '#b07cff', size: 0.32, shape: 'dodeca' },
  evidence: { color: '#7c8cff', size: 0.32, shape: 'box' },
}

const RELATION_COLOR: Record<string, string> = {
  blocks: '#ff6b6b',
  'leads to': '#3ecf6e',
  'evidenced by': '#7c8cff',
  'parked from': '#b07cff',
  supports: '#35b6ff',
}

function geometryFor(role: Role): THREE.BufferGeometry {
  const style = ROLE_STYLE[role]
  switch (style.shape) {
    case 'octa':
      return new THREE.OctahedronGeometry(style.size, 0)
    case 'ico':
      return new THREE.IcosahedronGeometry(style.size, 0)
    case 'dodeca':
      return new THREE.DodecahedronGeometry(style.size, 0)
    case 'box':
      return new THREE.BoxGeometry(style.size * 1.5, style.size * 1.5, style.size * 1.5)
    default:
      return new THREE.SphereGeometry(style.size, 22, 16)
  }
}

export default function GraphViewer({ graph, focusId, onSelect, onSettled, resetSignal, reducedMotion }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  const ctxRef = useRef<Context | null>(null)
  const simRef = useRef<Sim | null>(null)
  const meshRef = useRef(new Map<string, THREE.Mesh>())
  const labelRef = useRef(new Map<string, CSS2DObject>())
  const edgeRef = useRef<
    Array<{ line: THREE.Line; positions: THREE.BufferAttribute; from: string; to: string }>
  >([])
  const ringRef = useRef<THREE.Mesh | null>(null)
  const labelledRef = useRef(new Set<string>())
  const settledRef = useRef(false)
  const settleFrames = useRef(0)
  const cameraGoalRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const reducedRef = useRef(reducedMotion)
  const onSelectRef = useRef(onSelect)
  const onSettledRef = useRef(onSettled)
  const hadNodesRef = useRef(false)

  useEffect(() => {
    onSelectRef.current = onSelect
  }, [onSelect])

  useEffect(() => {
    onSettledRef.current = onSettled
  }, [onSettled])

  useEffect(() => {
    reducedRef.current = reducedMotion
  }, [reducedMotion])

  const frameAll = useCallback((instant: boolean) => {
    const ctx = ctxRef.current
    if (!ctx) return
    const sim = simRef.current
    const target = new THREE.Vector3()
    let radius = 4

    if (sim && sim.nodes.length > 0) {
      const box = new THREE.Box3()
      const point = new THREE.Vector3()
      for (const node of sim.nodes) box.expandByPoint(point.set(node.x, node.y, node.z))
      box.getCenter(target)
      radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 2.6)
    }

    // On a narrow (portrait) stage the horizontal field of view is the tighter
    // one, so frame against it or the outer ideas get clipped.
    const vertical = (ctx.camera.fov * Math.PI) / 180
    const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * Math.max(ctx.camera.aspect, 0.2))
    const fov = Math.min(vertical, horizontal)
    const distance = Math.min(Math.max((radius * 1.18) / Math.sin(fov / 2), 7), 34)
    const direction = new THREE.Vector3(0.62, 0.46, 1).normalize()
    const pos = target.clone().add(direction.multiplyScalar(distance))

    if (instant) {
      ctx.camera.position.copy(pos)
      ctx.controls.target.copy(target)
      ctx.controls.update()
      cameraGoalRef.current = null
    } else {
      cameraGoalRef.current = { pos, target }
    }
  }, [])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    } catch {
      setFailed(true)
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setClearColor(0xfff6e5, 0)
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.05
    host.appendChild(renderer.domElement)

    const labelRenderer = new CSS2DRenderer()
    labelRenderer.domElement.className = 'label-layer'
    host.appendChild(labelRenderer.domElement)

    const scene = new THREE.Scene()
    scene.fog = new THREE.Fog('#fff3dc', 26, 58)

    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 200)
    camera.position.set(8, 6, 11)

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.minDistance = 2.5
    controls.maxDistance = 40
    controls.enablePan = true
    controls.autoRotate = false

    scene.add(new THREE.HemisphereLight('#ffffff', '#ffd9b0', 1.6))

    const key = new THREE.DirectionalLight('#ffffff', 2.2)
    key.position.set(6, 9, 7)
    scene.add(key)

    const rim = new THREE.DirectionalLight('#8fd3ff', 1.3)
    rim.position.set(-7, 4, -6)
    scene.add(rim)

    const warm = new THREE.DirectionalLight('#ffcf8a', 0.8)
    warm.position.set(-4, -3, 5)
    scene.add(warm)

    // Calm depth cue: a sparse field of soft points instead of a grid.
    const dotCount = 260
    const dotPositions = new Float32Array(dotCount * 3)
    for (let i = 0; i < dotCount; i++) {
      const radius = 14 + Math.random() * 22
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(2 * Math.random() - 1)
      dotPositions[i * 3] = radius * Math.sin(phi) * Math.cos(theta)
      dotPositions[i * 3 + 1] = radius * Math.cos(phi) * 0.6
      dotPositions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta)
    }
    const dotGeometry = new THREE.BufferGeometry()
    dotGeometry.setAttribute('position', new THREE.BufferAttribute(dotPositions, 3))
    const dotMaterial = new THREE.PointsMaterial({
      color: '#b9d9f2',
      size: 0.08,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    })
    const dots = new THREE.Points(dotGeometry, dotMaterial)
    scene.add(dots)

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(TANGENT_RADIUS, 0.012, 4, 120),
      new THREE.MeshBasicMaterial({ color: '#c9a6ff', transparent: true, opacity: 0.4 }),
    )
    ring.rotation.x = -Math.PI / 2
    ring.visible = false
    ringRef.current = ring
    scene.add(ring)

    ctxRef.current = { renderer, labelRenderer, scene, camera, controls }

    const resize = () => {
      const width = host.clientWidth
      const height = host.clientHeight
      renderer.setSize(width, height, false)
      labelRenderer.setSize(width, height)
      camera.aspect = width / Math.max(height, 1)
      camera.updateProjectionMatrix()
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(host)

    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0

    const onPointerDown = (event: PointerEvent) => {
      downX = event.clientX
      downY = event.clientY
    }
    const onPointerUp = (event: PointerEvent) => {
      if (Math.hypot(event.clientX - downX, event.clientY - downY) > 6) return
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.set(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      )
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects([...meshRef.current.values()], false)
      if (hits.length > 0) {
        const id = hits[0].object.userData.nodeId as string | undefined
        onSelectRef.current(id ?? null)
      } else {
        onSelectRef.current(null)
      }
    }

    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)

    let raf = 0
    const clock = new THREE.Clock()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const dt = Math.min(clock.getDelta(), 0.05)

      const sim = simRef.current
      if (sim && !settledRef.current) {
        const energy = sim.step(dt) + sim.step(dt)
        if (energy < 0.02) settleFrames.current += 1
        else settleFrames.current = 0
        if (settleFrames.current > 60) {
          settledRef.current = true
          onSettledRef.current(sim.positions())
        }
      }

      if (sim) {
        for (const node of sim.nodes) {
          const mesh = meshRef.current.get(node.id)
          if (mesh) mesh.position.set(node.x, node.y, node.z)
        }
        for (const edge of edgeRef.current) {
          const a = sim.index.get(edge.from)
          const b = sim.index.get(edge.to)
          if (a === undefined || b === undefined) continue
          const na = sim.nodes[a]
          const nb = sim.nodes[b]
          edge.positions.setXYZ(0, na.x, na.y, na.z)
          edge.positions.setXYZ(1, nb.x, nb.y, nb.z)
          edge.positions.needsUpdate = true
        }
      }

      const goal = cameraGoalRef.current
      if (goal) {
        const ease = reducedRef.current ? 1 : 0.075
        camera.position.lerp(goal.pos, ease)
        controls.target.lerp(goal.target, ease)
        if (camera.position.distanceTo(goal.pos) < 0.02) cameraGoalRef.current = null
      }

      controls.update()
      renderer.render(scene, camera)
      labelRenderer.render(scene, camera)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      controls.dispose()
      for (const label of labelRef.current.values()) label.element.remove()
      labelRef.current.clear()
      for (const mesh of meshRef.current.values()) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
      }
      meshRef.current.clear()
      for (const edge of edgeRef.current) {
        edge.line.geometry.dispose()
        ;(edge.line.material as THREE.Material).dispose()
      }
      edgeRef.current = []
      dotGeometry.dispose()
      dotMaterial.dispose()
      ring.geometry.dispose()
      ;(ring.material as THREE.Material).dispose()
      renderer.dispose()
      renderer.domElement.remove()
      labelRenderer.domElement.remove()
      ctxRef.current = null
      simRef.current = null
      ringRef.current = null
    }
  }, [])

  // Rebuild the graph objects when the compiled graph changes.
  useEffect(() => {
    const ctx = ctxRef.current
    if (!ctx) return
    const { scene } = ctx

    for (const label of labelRef.current.values()) label.element.remove()
    labelRef.current.clear()
    for (const mesh of meshRef.current.values()) {
      scene.remove(mesh)
      mesh.geometry.dispose()
      ;(mesh.material as THREE.Material).dispose()
    }
    meshRef.current.clear()
    for (const edge of edgeRef.current) {
      scene.remove(edge.line)
      edge.line.geometry.dispose()
      ;(edge.line.material as THREE.Material).dispose()
    }
    edgeRef.current = []

    const sim = createSim(graph)
    simRef.current = sim
    settledRef.current = false
    settleFrames.current = 0

    const labelLimit = 18
    const ordered = [...graph.nodes].sort((a, b) => {
      const rank = (role: Role) => (role === 'anchor' ? 0 : role === 'blocker' ? 1 : role === 'action' ? 2 : 3)
      return rank(a.role) - rank(b.role) || b.certainty - a.certainty
    })
    const labelled = new Set(ordered.slice(0, labelLimit).map((node) => node.id))
    labelledRef.current = labelled

    for (const node of graph.nodes) {
      const style = ROLE_STYLE[node.role]
      const material = new THREE.MeshStandardMaterial({
        color: style.color,
        roughness: 0.36,
        metalness: node.role === 'blocker' || node.role === 'evidence' ? 0.3 : 0.08,
        flatShading: true,
        wireframe: node.certainty < 0.6,
        transparent: true,
        opacity: 1,
        emissive: new THREE.Color(style.color),
        emissiveIntensity: 0.28,
      })
      const mesh = new THREE.Mesh(geometryFor(node.role), material)
      mesh.userData.nodeId = node.id
      scene.add(mesh)
      meshRef.current.set(node.id, mesh)

      const element = document.createElement('div')
      element.className = `node-label role-${node.role}`
      if (node.certainty < 0.6) element.classList.add('is-unsure')
      const dot = document.createElement('span')
      dot.className = 'node-dot'
      const text = document.createElement('span')
      text.className = 'node-text'
      text.textContent = node.label
      element.append(dot, text)

      const label = new CSS2DObject(element)
      label.position.set(0, style.size + 0.4, 0)
      label.visible = labelled.has(node.id) || node.role === 'anchor'
      mesh.add(label)
      labelRef.current.set(node.id, label)
    }

    for (const edge of graph.edges) {
      const material = new THREE.LineBasicMaterial({
        color: new THREE.Color(RELATION_COLOR[edge.relation] ?? '#5f7f9e'),
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
      const geometry = new THREE.BufferGeometry()
      const positions = new THREE.BufferAttribute(new Float32Array(6), 3)
      geometry.setAttribute('position', positions)
      const line = new THREE.Line(geometry, material)
      line.frustumCulled = false
      scene.add(line)
      edgeRef.current.push({ line, positions, from: edge.from, to: edge.to })
    }

    if (ringRef.current) ringRef.current.visible = graph.nodes.some((node) => node.role === 'tangent')

    if (graph.nodes.length === 0) {
      hadNodesRef.current = false
    } else if (!hadNodesRef.current) {
      hadNodesRef.current = true
      frameAll(reducedRef.current)
    }
  }, [graph, frameAll])

  // Focus: dim everything that is not the selected idea and its neighbours.
  useEffect(() => {
    const sim = simRef.current
    if (!sim) return

    const neighbours = new Set<string>()
    if (focusId) {
      for (const edge of graph.edges) {
        if (edge.from === focusId) neighbours.add(edge.to)
        if (edge.to === focusId) neighbours.add(edge.from)
      }
    }

    for (const node of graph.nodes) {
      const mesh = meshRef.current.get(node.id)
      if (!mesh) continue
      const material = mesh.material as THREE.MeshStandardMaterial
      const active = !focusId || node.id === focusId || neighbours.has(node.id)
      material.opacity = focusId ? (active ? 1 : 0.13) : 1
      material.emissiveIntensity = node.id === focusId ? 0.6 : 0.28

      const label = labelRef.current.get(node.id)
      if (label) {
        label.visible = focusId ? active : labelledRef.current.has(node.id) || node.role === 'anchor'
        label.element.classList.toggle('is-focus', node.id === focusId)
      }
    }

    for (const edge of edgeRef.current) {
      const material = edge.line.material as THREE.LineBasicMaterial
      if (!focusId) material.opacity = 0.32
      else if (edge.from === focusId || edge.to === focusId) material.opacity = 0.75
      else material.opacity = 0.045
    }

    if (focusId) {
      const index = sim.index.get(focusId)
      if (index !== undefined) {
        const node = sim.nodes[index]
        const pos = new THREE.Vector3(node.x, node.y, node.z)
        const offset = new THREE.Vector3(0.7, 0.5, 1).normalize().multiplyScalar(5.4)
        cameraGoalRef.current = { pos: pos.clone().add(offset), target: pos }
      }
    }
  }, [focusId, graph])

  useEffect(() => {
    if (resetSignal > 0) frameAll(reducedRef.current)
  }, [resetSignal, frameAll])

  if (failed) {
    return (
      <div className="viewer-fallback">
        <p>This device could not start a 3D view.</p>
        <p>Your ideas are safe — use Export outline to read them as text.</p>
      </div>
    )
  }

  return (
    <div
      className="viewer"
      ref={hostRef}
      role="application"
      aria-label="3D idea map. Use the outline export for an accessible text version."
    />
  )
}
