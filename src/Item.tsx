import { Text } from '@react-three/drei'
import { Interactable, TextInput, usePlacementState } from '@xrift/world-components'
import { useEffect, useId, useState, useSyncExternalStore } from 'react'
import { MathUtils, SRGBColorSpace, VideoTexture } from 'three'
import { isPersonalLink, receiveScreen } from './receiveScreen'
import { ScreenAdjustment } from './ScreenAdjustment'
import { adjustScreenLayout, DEFAULT_LAYOUT, getScreenLayout, resetScreenLayout, subscribeScreenLayout, YAW_STEP_DEGREES } from './screenLayout'

const WIDTH = 2.8
const HEIGHT = 1.575
const BOTTOM_BEZEL = 0.045
const SCREEN_FACE_Z = 0.014
const BUTTON_WIDTH = 0.82
const BUTTON_HEIGHT = 0.2
const CONTROL_BAR_HEIGHT = BUTTON_HEIGHT + 0.02
const CONTROL_BAR_Y = (HEIGHT + CONTROL_BAR_HEIGHT) / 2
const CONTROL_BAR_LEFT = -WIDTH / 2 + 0.1
const CONTROL_BUTTON_SCALE = 0.5
const CONTROL_BUTTON_WIDTH = BUTTON_WIDTH * CONTROL_BUTTON_SCALE
const FIRST_BUTTON_X = CONTROL_BAR_LEFT + CONTROL_BUTTON_WIDTH / 2
const CONTROL_BUTTON_SPACING = CONTROL_BUTTON_WIDTH + 0.06
const IDLE = 'Pair with a Mac on your LAN'
const MOVE_STEP = 0.15
type Frame = { texture: VideoTexture; width: number; height: number }

const PERSONAL_LINK_STORAGE_KEY = 'xrift-lan-display:personal-link'
const linkListeners = new Set<() => void>()
let inMemoryLink: string | undefined

function getRememberedLink() {
  if (inMemoryLink !== undefined) return inMemoryLink
  try {
    const value = window.localStorage.getItem(PERSONAL_LINK_STORAGE_KEY)
    return value && isPersonalLink(value) ? value : ''
  } catch {
    return ''
  }
}

function subscribeLink(listener: () => void) {
  linkListeners.add(listener)
  return () => { linkListeners.delete(listener) }
}

function rememberLink(value: string) {
  try {
    if (value) window.localStorage.setItem(PERSONAL_LINK_STORAGE_KEY, value)
    else window.localStorage.removeItem(PERSONAL_LINK_STORAGE_KEY)
    inMemoryLink = undefined
  } catch {
    // Keep pairing usable for this tab when the browser blocks storage.
    inMemoryLink = value
  }
  linkListeners.forEach((listener) => listener())
}

function ButtonFace({ label }: { label: string }) {
  return (
    <group scale={CONTROL_BUTTON_SCALE}>
      <mesh>
        <boxGeometry args={[BUTTON_WIDTH, BUTTON_HEIGHT, 0.03]} />
        <meshBasicMaterial color="#a6e4d7" />
      </mesh>
      <Text position={[0, 0, 0.017]} fontSize={0.076} color="#102720">{label}</Text>
    </group>
  )
}

export function Item({ preview = false }: { preview?: boolean } = {}) {
  const { mode } = usePlacementState()
  const isPreview = preview || mode === 'preview'
  const inputId = useId()
  const personalLink = useSyncExternalStore(subscribeLink, getRememberedLink, () => '')
  const layout = useSyncExternalStore(subscribeScreenLayout, getScreenLayout, () => DEFAULT_LAYOUT)
  const [pairing, setPairing] = useState('')
  const [status, setStatus] = useState(IDLE)
  const [frame, setFrame] = useState<Frame>()
  const [adjusting, setAdjusting] = useState(false)

  function connect(value: string) {
    setStatus('Connecting to Mac…')
    setPairing(value)
  }

  useEffect(() => {
    if (isPreview || !pairing) return
    const controller = new AbortController()
    const { signal } = controller
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    let currentFrame: Frame | undefined

    const stop = () => {
      controller.abort()
      video.pause()
      video.srcObject = null
      currentFrame?.texture.dispose()
    }
    const fail = (message: string) => {
      if (signal.aborted) return
      stop()
      setFrame(undefined)
      setPairing('')
      setStatus(message)
    }
    const updateFrame = () => {
      const { videoWidth: width, videoHeight: height } = video
      if (!width || !height || video.readyState < 2) return
      if (currentFrame?.width === width && currentFrame.height === height) return
      currentFrame?.texture.dispose()
      const texture = new VideoTexture(video)
      texture.colorSpace = SRGBColorSpace
      currentFrame = { texture, width, height }
      setFrame(currentFrame)
    }
    video.addEventListener('playing', updateFrame, { signal })
    video.addEventListener('resize', updateFrame, { signal })
    video.addEventListener('loadeddata', updateFrame, { signal })
    void receiveScreen(pairing, video, signal, fail)
    return stop
  }, [isPreview, pairing])

  const visibleFrame = isPreview ? undefined : frame
  const scale = visibleFrame ? Math.min(WIDTH / visibleFrame.width, HEIGHT / visibleFrame.height) : 1
  const screenLayout = isPreview ? DEFAULT_LAYOUT : layout
  const screenScale = screenLayout.size / 10
  const yaw = MathUtils.degToRad(screenLayout.yaw * YAW_STEP_DEGREES)
  return (
    <group position={[screenLayout.x * MOVE_STEP, 1.32 + screenLayout.y * MOVE_STEP, screenLayout.z * MOVE_STEP]} rotation-y={yaw}>
      <group scale={screenScale} position-z={-SCREEN_FACE_Z * screenScale}>
        <mesh position={[0, (CONTROL_BAR_HEIGHT - BOTTOM_BEZEL) / 2, -0.04]}>
          <boxGeometry args={[WIDTH + 0.08, HEIGHT + CONTROL_BAR_HEIGHT + BOTTOM_BEZEL, 0.09]} />
          <meshBasicMaterial color="#283741" />
        </mesh>
        <mesh position={[0, 0, 0.01]}>
          <planeGeometry args={[WIDTH, HEIGHT]} />
          <meshBasicMaterial color="#0d151a" />
        </mesh>
        {visibleFrame ? (
          <mesh position={[0, 0, SCREEN_FACE_Z]} scale={[visibleFrame.width * scale, visibleFrame.height * scale, 1]}>
            <planeGeometry args={[1, 1]} />
            <meshBasicMaterial map={visibleFrame.texture} toneMapped={false} />
          </mesh>
        ) : (
          <Text position={[0, 0, 0.02]} fontSize={0.11} maxWidth={WIDTH - 0.18} textAlign="center" color="#c3d6e0">
            {isPreview ? 'LAN Display' : status === IDLE && personalLink ? 'Connect to your Mac' : status}
          </Text>
        )}
        {!isPreview && (
          <group position={[0, CONTROL_BAR_Y, 0.03]}>
            {pairing ? (
              <group position={[FIRST_BUTTON_X, 0, 0]}>
                <Interactable id={inputId + '-disconnect'} interactionText="Macとの接続を終了" onInteract={() => {
                  setFrame(undefined)
                  setPairing('')
                  setStatus(IDLE)
                }}>
                  <ButtonFace label="Disconnect" />
                </Interactable>
              </group>
            ) : personalLink ? (
              <>
                <group position={[FIRST_BUTTON_X, 0, 0]}>
                  <Interactable id={inputId + '-connect'} interactionText="個人用リンクでMacに接続" onInteract={() => connect(personalLink)}>
                    <ButtonFace label="Connect" />
                  </Interactable>
                </group>
                <group position={[FIRST_BUTTON_X + CONTROL_BUTTON_SPACING, 0, 0]}>
                  <Interactable id={inputId + '-forget'} interactionText="このブラウザから個人用リンクを消す" onInteract={() => {
                    rememberLink('')
                    setStatus(IDLE)
                  }}>
                    <ButtonFace label="Forget" />
                  </Interactable>
                </group>
              </>
            ) : (
              <group position={[FIRST_BUTTON_X, 0, 0]}>
                <TextInput id={inputId} maxLength={256} placeholder="MacのペアリングURL" interactionText="MacのペアリングURLを入力" onSubmit={(value) => {
                  const url = value.trim()
                  if (!url) return
                  if (isPersonalLink(url)) rememberLink(url)
                  connect(url)
                }}>
                  <ButtonFace label="Pair" />
                </TextInput>
              </group>
            )}
            <group position={[FIRST_BUTTON_X + 2 * CONTROL_BUTTON_SPACING, 0, 0]}>
              <Interactable id={inputId + '-adjust'}
                interactionText={adjusting ? 'スクリーンの調整を閉じる' : 'スクリーンの位置・大きさ・向きを調整する'}
                onInteract={() => setAdjusting((open) => !open)}>
                <ButtonFace label={adjusting ? 'Done' : 'Adjust'} />
              </Interactable>
            </group>
          </group>
        )}
        {visibleFrame && (
          <Text position={[WIDTH / 2 - 0.075, CONTROL_BAR_Y, 0.05]} anchorX="right" fontSize={0.064} color="#c3d6e0">
            {visibleFrame.width} × {visibleFrame.height}
          </Text>
        )}
      </group>
      {!isPreview && adjusting && (
        <ScreenAdjustment id={inputId} screenTop={HEIGHT / 2 * screenScale}
          layout={layout} onAdjust={adjustScreenLayout} onReset={resetScreenLayout} />
      )}
    </group>
  )
}
