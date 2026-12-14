import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { storeMedia } from './media.js'

/**
 * Menu items' photos (product owner, 2026-11-22). Each item may have one: a square JPEG made by the panel's cropper
 * (ImageCrop, `square`), kept with the other media files and named by the item's `photo` ({ id, mime, size,
 * updatedAt }). Anyone may see them, like the menu itself.
 *
 * The printed menu's items start with a drawn picture each (menu-photos/<item id>.jpg), put in once: on the first
 * start with this code, an item that still has its printed name and no photo gets its picture. After that the
 * staff's choices stand, a removed photo stays removed.
 */

const SAMPLE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'menu-photos')

/** A cropped 800-pixel JPEG is far smaller; this only keeps out what is not one. */
export const MENU_PHOTO_MAX_BYTES = 3 * 1024 * 1024

/** What the menu sends about an item's photo: its file id (the address of /api/menu/photos/:id), or null. */
export const menuPhotoId = (item) => item.photo?.id ?? null

/** The item whose photo is the file `id`, or null. */
export const itemWithPhoto = (db, id) => (db.menu || []).find((m) => m.photo?.id === id) || null

/**
 * Gives the printed menu's items their drawn pictures, once. Returns how many were given; 0 when this ran before
 * or there are no pictures here.
 */
export async function seedMenuPhotos(db, printedMenu) {
  if (db.settings?.menuPhotosSeeded || !fs.existsSync(SAMPLE_DIR)) return 0
  const printedName = new Map(printedMenu.map((m) => [m.id, m.name]))
  let given = 0
  for (const item of db.menu || []) {
    // A renamed item may be something else now; its picture would be wrong.
    if (item.photo || printedName.get(item.id) !== item.name) continue
    const file = path.join(SAMPLE_DIR, `${item.id}.jpg`)
    if (!fs.existsSync(file)) continue
    const body = await fs.promises.readFile(file)
    const id = await storeMedia(body, 'image/jpeg')
    item.photo = { id, mime: 'image/jpeg', size: body.length, updatedAt: new Date().toISOString(), sample: true }
    given += 1
  }
  db.settings = { ...(db.settings || {}), menuPhotosSeeded: new Date().toISOString() }
  return given
}
