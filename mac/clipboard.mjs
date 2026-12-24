export async function copyInput(input) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(input.value)
      return true
    }
  } catch {
    // Clipboard API permissions can be denied even on HTTPS.
  }
  input.focus()
  input.select()
  input.setSelectionRange(0, input.value.length)
  try {
    // LAN HTTP pages can still copy selected text in browsers that support this.
    return document.execCommand('copy')
  } catch {
    return false
  }
}
