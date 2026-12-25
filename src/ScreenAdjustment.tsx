import { Text } from '@react-three/drei'
import { Interactable } from '@xrift/world-components'

import { YAW_STEP_DEGREES, type ScreenLayout } from './screenLayout'

const PANEL_HEIGHT = 1.24

const rows = [
  { field: 'x', label: 'Left / right', decrease: '左に移動', increase: '右に移動' },
  { field: 'y', label: 'Down / up', decrease: '下に移動', increase: '上に移動' },
  { field: 'z', label: 'Far / near', decrease: '奥に移動', increase: '手前に移動' },
  { field: 'size', label: 'Size', decrease: '縮小', increase: '拡大' },
  { field: 'yaw', label: 'Y rotation', decrease: 'Y軸まわりに−3度回転', increase: 'Y軸まわりに＋3度回転' },
] as const

function AdjustmentButton({ id, label, hint, onInteract, width = 0.22 }: {
  id: string
  label: string
  hint: string
  onInteract: () => void
  width?: number
}) {
  return (
    <Interactable id={id} interactionText={hint} onInteract={onInteract}>
      <mesh>
        <boxGeometry args={[width, 0.135, 0.03]} />
        <meshBasicMaterial color="#a6e4d7" />
      </mesh>
      <Text position={[0, 0, 0.018]} fontSize={0.069} color="#102720">{label}</Text>
    </Interactable>
  )
}

export function ScreenAdjustment({ id, screenTop, layout, onAdjust, onReset }: {
  id: string
  screenTop: number
  layout: ScreenLayout
  onAdjust: (field: keyof ScreenLayout, step: number) => void
  onReset: () => void
}) {
  const values = { x: '', y: '', z: '', size: ` ${layout.size * 10}%`, yaw: ` ${layout.yaw * YAW_STEP_DEGREES}°` }
  return (
    <group position={[0, screenTop - PANEL_HEIGHT / 2 - 0.04, 0.14]}>
      <mesh>
        <boxGeometry args={[1.26, PANEL_HEIGHT, 0.05]} />
        <meshBasicMaterial color="#172630" />
      </mesh>
      <Text position={[0, 0.48, 0.027]} fontSize={0.086} color="#e3edf2">Display settings</Text>
      {rows.map(({ field, label, decrease, increase }, index) => (
        <group key={field} position={[0, 0.29 - index * 0.16, 0.047]}>
          <Text position={[-0.52, 0, 0]} anchorX="left" fontSize={0.069} color="#e3edf2">
            {label + values[field]}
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
      <group position={[0, -0.51, 0.047]}>
        <AdjustmentButton id={id + '-reset-layout'} label="Reset" width={0.42}
          hint="スクリーンの位置・大きさ・向きを元に戻す" onInteract={onReset} />
      </group>
    </group>
  )
}
