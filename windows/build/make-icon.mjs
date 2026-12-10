// shortcut: wraps a 256x256 upscale of the existing 130x130 app art as a single-entry .ico (electron-builder
// requires 256x256 minimum). Good enough for the installer/taskbar; upgrade to real multi-res source art (a
// proper 16..256 icon set) if it looks soft anywhere.
import { readFileSync, writeFileSync } from 'node:fs'

const png = readFileSync('icon-256.png')
const w = png.readUInt32BE(16), h = png.readUInt32BE(20)

const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0) // reserved
header.writeUInt16LE(1, 2) // type: icon
header.writeUInt16LE(1, 4) // image count

const entry = Buffer.alloc(16)
entry.writeUInt8(w >= 256 ? 0 : w, 0)
entry.writeUInt8(h >= 256 ? 0 : h, 1)
entry.writeUInt8(0, 2) // colour palette
entry.writeUInt8(0, 3) // reserved
entry.writeUInt16LE(1, 4) // colour planes
entry.writeUInt16LE(32, 6) // bits per pixel
entry.writeUInt32LE(png.length, 8) // image data size
entry.writeUInt32LE(6 + 16, 12) // offset

writeFileSync('icon.ico', Buffer.concat([header, entry, png]))
console.log('built icon.ico from', w + 'x' + h, 'source')
