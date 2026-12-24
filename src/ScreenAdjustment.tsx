import { Text } from '@react-three/drei'
import { Interactable } from '@xrift/world-components'
import { useState } from 'react'

export const DEFAULT_LAYOUT = { x: 0, y: 0, z: 0, size: 8 }
export type ScreenLayout = typeof DEFAULT_LAYOUT

const rows = [
  { field: 'x', label: 'Left / right', decrease: '左に移動', increase: '右に移動' },
  { field: 'y', label: 'Down / up', decrease: '下に移動', increase: '上に移動' },
  { field: 'z', label: 'Far / near', decrease: '奥に移動', increase: '手前に移動' },
  { field: 'size', label: 'Size', decrease: '縮小', increase: '拡大' },
] as const

function AdjustmentButton({ id, label, hint, onInteract, width = 0.25 }: {
  id: string
  label: string
  hint: string
  onInteract: () => void
  width?: number
}) {
  return (
    <Interactable id={id} interactionText={hint} onInteract={onInteract}>
      <mesh>
        <boxGeometry args={[width, 0.16, 0.03]} />
        <meshBasicMaterial color="#a6e4d7" />
      </mesh>
      <Text position={[0, 0, 0.018]} fontSize={0.073} color="#102720">{label}</Text>
    </Interactable>
  )
}

export function ScreenAdjustment({ id, handleY, layout, onAdjust, onReset }: {
  id: string
  handleY: number
  layout: ScreenLayout
  onAdjust: (field: keyof ScreenLayout, step: number) => void
  onReset: () => void
}) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <group position={[0, handleY, 0.075]}>
        <AdjustmentButton id={id + '-adjust'} label={open ? 'Done' : 'Adjust'} width={0.52}
          hint={open ? 'スクリーンの調整を閉じる' : 'スクリーンの位置と大きさを調整する'}
          onInteract={() => setOpen(!open)} />
      </group>
      {open && (
        <group position={[0, Math.min(0, handleY - 0.7), 0.14]}>
          <mesh>
            <boxGeometry args={[1.26, 1.16, 0.05]} />
            <meshBasicMaterial color="#172630" />
          </mesh>
          <Text position={[0, 0.455, 0.027]} fontSize={0.086} color="#e3edf2">Position &amp; size</Text>
          {rows.map(({ field, label, decrease, increase }, index) => (
            <group key={field} position={[0, 0.26 - index * 0.18, 0.047]}>
              <Text position={[-0.52, 0, 0]} anchorX="left" fontSize={0.069} color="#e3edf2">
                {field === 'size' ? label + ' ' + layout.size * 10 + '%' : label}
              </Text>
              <group position={[0.17, 0, 0]}>
                <AdjustmentButton id={id + '-' + field + '-minus'} label="−" hint={decrease}
                  onInteract={() => onAdjust(field, -1)} />
              </group>
              <group position={[0.46, 0, 0]}>
                <AdjustmentButton id={id + '-' + field + '-plus'} label="+" hint={increase}
                  onInteract={() => onAdjust(field, 1)} />
              </group>
            </group>
          ))}
          <group position={[0, -0.46, 0.047]}>
            <AdjustmentButton id={id + '-reset-layout'} label="Reset" width={0.47}
              hint="スクリーンの位置と大きさを元に戻す" onInteract={onReset} />
          </group>
        </group>
      )}
    </>
  )
}
