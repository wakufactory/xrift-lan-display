import { createSocket } from 'node:dgram'
import { isPrivateIPv4 } from '../shared/signaling.mjs'

// RFC 8489 Binding over IPv4. This socket discovers candidates for the two
// browsers on the LAN and does not carry video or allocate TURN relays.
export function listenForBindings(address, port, onReply) {
  const socket = createSocket('udp4')
  const cookie = 0x2112a442
  socket.on('message', (message, remote) => {
    if (
      message.length < 20 ||
      message.readUInt16BE(0) !== 0x0001 ||
      message.readUInt16BE(2) !== message.length - 20 ||
      message.readUInt32BE(4) !== cookie ||
      !isPrivateIPv4(remote.address)
    ) return

    const reply = Buffer.alloc(32)
    reply.writeUInt16BE(0x0101, 0) // Binding Success Response
    reply.writeUInt16BE(12, 2)
    message.copy(reply, 4, 4, 20) // Magic cookie and transaction ID
    reply.writeUInt16BE(0x0020, 20) // XOR-MAPPED-ADDRESS
    reply.writeUInt16BE(8, 22)
    reply[25] = 1 // IPv4
    reply.writeUInt16BE(remote.port ^ (cookie >>> 16), 26)
    remote.address.split('.').forEach((octet, index) => {
      reply[28 + index] = Number(octet) ^ reply[4 + index]
    })
    socket.send(reply, remote.port, remote.address, onReply)
  })
  return new Promise((resolve, reject) => {
    socket.once('error', reject).bind(port, address, resolve)
  })
}
