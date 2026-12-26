import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  NotFoundException,
  RGBLuminanceSource,
} from "@zxing/library"

// Loaded only after the user opens the camera. No image leaves the browser.
export function createDecoder(products: boolean) {
  const reader = new MultiFormatReader()
  const formats = [BarcodeFormat.QR_CODE]
  if (products)
    formats.push(
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.ITF,
    )
  reader.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS, formats]]))
  return ({ data, width, height }: ImageData) => {
    const gray = new Uint8ClampedArray(width * height)
    for (let i = 0, j = 0; i < gray.length; i++, j += 4) {
      gray[i] = (data[j]! + 2 * data[j + 1]! + data[j + 2]!) >> 2
    }
    const source = new RGBLuminanceSource(gray, width, height)
    try {
      return reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(source))).getText()
    } catch (error) {
      if (error instanceof NotFoundException) return null
      throw error
    } finally {
      reader.reset()
    }
  }
}
