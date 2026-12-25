import { copyInput } from './clipboard.mjs'

const form = document.querySelector('#pairing-form')
const formHeading = document.querySelector('#form-heading')
const formHelp = document.querySelector('#form-help')
const codeInput = document.querySelector('#code')
const codeLabel = document.querySelector('#code-label')
const showButton = document.querySelector('#show-url')
const result = document.querySelector('#pairing-result')
const pairingUrl = document.querySelector('#pairing-url')
const pairingLabel = document.querySelector('#pairing-url-label')
const copyButton = document.querySelector('#copy-url')
const resetButton = document.querySelector('#reset')
const connectHint = document.querySelector('#connect-hint')
const status = document.querySelector('#status')
let personalResult = false

function showLink({ url, personal = false }) {
  personalResult = personal
  codeInput.value = ''
  pairingUrl.value = url
  pairingLabel.textContent = personal ? 'ペアリングリンク' : '今回の共有だけに使うリンク'
  copyButton.textContent = personal ? 'ペアリングリンクをコピー' : '一時リンクをコピー'
  resetButton.textContent = personal ? 'このブラウザの登録を解除' : '別のコードを入力'
  connectHint.hidden = !personal
  form.hidden = true
  result.hidden = false
  copyButton.focus()
  status.textContent = ''
}

function rememberedRequest(method) {
  return fetch('/viewer/remembered', {
    method,
    mode: 'same-origin',
    signal: AbortSignal.timeout(5000),
  })
}

async function restoreRegistration() {
  if (location.protocol !== 'https:') return false
  try {
    const response = await rememberedRequest('POST')
    if (response.status === 200) {
      showLink(await response.json())
      return true
    }
    return response.headers.get('X-XRift-Pairing-Mode') !== 'temporary'
  } catch {
    return true
  }
}

const personalMode = await restoreRegistration()
if (result.hidden) {
  if (!personalMode) {
    formHeading.textContent = '今回の共有に接続する'
    formHelp.textContent = '送信Macのページに表示された8桁のコードを入力します。'
    codeLabel.textContent = '一時リンク用コード'
    showButton.textContent = '一時リンクを表示'
  }
  form.hidden = false
  status.textContent = ''
}

form.addEventListener('submit', async (event) => {
  event.preventDefault()
  const code = codeInput.value.normalize('NFKC').replace(/\s/g, '')
  if (!/^\d{8}$/.test(code)) {
    status.textContent = '8桁の数字を入力してください。'
    return
  }
  showButton.disabled = true
  status.textContent = '確認中…'
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body: code,
      mode: 'same-origin',
      signal: AbortSignal.timeout(5000),
    })
    if (response.ok) {
      showLink(await response.json())
    } else if (response.status === 404) {
      status.textContent = 'Macで画面共有を開始してから、もう一度お試しください。'
    } else if (response.status === 429) {
      status.textContent = '試行回数が上限に達しました。1分ほど待ってからお試しください。'
    } else {
      status.textContent = 'コードが一致しません。Macに表示されたコードを確認してください。'
    }
  } catch {
    status.textContent = 'Macに接続できません。LAN接続を確認して、もう一度お試しください。'
  } finally {
    showButton.disabled = false
  }
})

copyButton.onclick = async () => {
  status.textContent = await copyInput(pairingUrl)
    ? pairingLabel.textContent + 'をコピーしました。'
    : 'URLを選択しました。端末のコピー操作でコピーしてください。'
}

resetButton.onclick = async () => {
  if (personalResult) {
    resetButton.disabled = true
    try {
      const response = await rememberedRequest('DELETE')
      if (!response.ok) throw new Error('Could not forget this browser')
    } catch {
      status.textContent = '登録を解除できません。Macに接続して、もう一度お試しください。'
      return
    } finally {
      resetButton.disabled = false
    }
  }
  personalResult = false
  pairingUrl.value = ''
  result.hidden = true
  form.hidden = false
  status.textContent = ''
  codeInput.focus()
}
