"use client"

import { Button } from "@coredesk/ui/button"
import { Input } from "@coredesk/ui/form"
import { Dialog, DialogTrigger, ModalContent } from "@coredesk/ui/sheet"
import { Camera, CameraOff } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import { productionPath, type ScanKind, scanValue } from "@/lib/scan-code"

const guidance = {
  member: "Show the member’s QR code to check them in.",
  barcode: "Scan a product barcode to fill this field. Review it before saving.",
  product: "Center one barcode or product QR code in the frame.",
  production: "Show a work order or job card QR code to open it.",
}

function cameraError(error: unknown) {
  switch (error instanceof DOMException && error.name) {
    case "NotAllowedError":
    case "SecurityError":
      return "Camera access is blocked. Allow camera access in your browser’s site settings, then retry."
    case "NotFoundError":
      return "No camera found. Connect a camera or use another device."
    case "NotReadableError":
      return "Camera unavailable. Close other apps using it, then retry."
    default:
      return "Couldn’t start scanning. Try again or enter the code manually."
  }
}

type ScanProps = {
  kind: ScanKind
  onScan: (value: string) => void
  disabled?: boolean
  compact?: boolean
  className?: string
}

export function CameraScan({ kind, onScan, disabled, compact, className }: ScanProps) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size={compact ? "icon" : "md"}
          aria-label="Scan with camera"
          title="Scan with camera"
          disabled={disabled}
          className={className}
        >
          <Camera aria-hidden />
          {!compact && "Scan with camera"}
        </Button>
      </DialogTrigger>
      <ModalContent title="Scan with camera" description={guidance[kind]} icon={<Camera />}>
        <CameraView kind={kind} close={() => setOpen(false)} onScan={onScan} />
      </ModalContent>
    </Dialog>
  )
}

function CameraView({
  kind,
  close,
  onScan,
}: Pick<ScanProps, "kind" | "onScan"> & { close: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState("")
  const [attempt, retry] = useState(0)
  const [scanning, setScanning] = useState(false)
  const product = kind === "product" || kind === "barcode"
  const finish = useEffectEvent((value?: string) => {
    close()
    if (value) onScan(value)
  })

  useEffect(() => {
    const preview = video.current!
    let stopped = false
    let stream: MediaStream | undefined
    let timer: ReturnType<typeof setTimeout>
    function stop() {
      stopped = true
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
      preview.srcObject = null
    }
    function dismiss() {
      stop()
      finish()
    }
    function visibility() {
      if (document.hidden) dismiss()
    }
    function fail(message: string) {
      if (stopped) return
      stop()
      setError(message)
    }

    async function start() {
      setScanning(false)
      if (!window.isSecureContext) return fail("Open CoreDesk over HTTPS to use the camera.")
      if (!navigator.mediaDevices?.getUserMedia)
        return fail(
          "This browser doesn’t support camera access. Use another browser or enter the code manually.",
        )
      const { createDecoder } = await import("@/lib/camera-decoder")
      if (stopped) return
      const decode = createDecoder(product)
      const canvas = document.createElement("canvas")
      const context = canvas.getContext("2d", { willReadFrequently: true })
      if (!context) return fail("This browser can’t read camera images.")
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        audio: false,
      })
      // Permission can resolve after cancel, retry, or navigation.
      if (stopped) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }
      stream
        .getVideoTracks()[0]
        ?.addEventListener("ended", () => fail("The camera disconnected. Reconnect it and retry."))
      preview.srcObject = stream
      await preview.play()
      if (stopped) return
      const scale = Math.min(1, 1280 / Math.max(preview.videoWidth, preview.videoHeight))
      canvas.width = Math.round(preview.videoWidth * scale)
      canvas.height = Math.round(preview.videoHeight * scale)
      setScanning(true)
      const read = () => {
        if (stopped) return
        let text: string | null
        try {
          context.drawImage(preview, 0, 0, canvas.width, canvas.height)
          text = decode(context.getImageData(0, 0, canvas.width, canvas.height))
        } catch {
          return fail("Couldn’t read the camera image. Retry or enter the code manually.")
        }
        if (text !== null) {
          const value = scanValue(kind, text)
          if (!value)
            return fail("That code doesn’t match this screen. Check the label and try again.")
          stop()
          finish(value)
          return
        }
        timer = setTimeout(read, 200)
      }
      read()
    }
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("pagehide", dismiss)
    start().catch((error) => fail(cameraError(error)))
    return () => {
      document.removeEventListener("visibilitychange", visibility)
      window.removeEventListener("pagehide", dismiss)
      stop()
    }
  }, [kind, product, attempt])

  return (
    <div className="grid gap-3 text-sm">
      <div
        className="relative mx-auto w-fit max-w-full overflow-hidden rounded-lg bg-black"
        hidden={!!error}
      >
        <video
          ref={video}
          playsInline
          muted
          autoPlay
          aria-label="Camera preview"
          className="block max-h-[52dvh] max-w-full"
        />
        {scanning && !error && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 grid place-items-center [container-type:size]"
          >
            <div
              className={`relative rounded-xl shadow-[0_0_0_100vmax_#0008] [&>span]:absolute [&>span]:size-6 [&>span]:border-white [&>span]:drop-shadow-sm ${
                product ? "aspect-2/1 w-[min(84cqw,144cqh)]" : "aspect-square w-[74cqmin]"
              }`}
            >
              <span className="top-0 left-0 rounded-tl-xl border-t-4 border-l-4" />
              <span className="top-0 right-0 rounded-tr-xl border-t-4 border-r-4" />
              <span className="bottom-0 left-0 rounded-bl-xl border-b-4 border-l-4" />
              <span className="right-0 bottom-0 rounded-br-xl border-r-4 border-b-4" />
            </div>
          </div>
        )}
      </div>
      {error ? (
        <div className="grid justify-items-start gap-3">
          <div role="alert" className="flex gap-2">
            <CameraOff className="mt-0.5 size-4 shrink-0" />
            {error}
          </div>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setError("")
              retry((n) => n + 1)
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <p role="status">
          {scanning ? "Hold one code steady inside the box." : "Waiting for camera access…"}
        </p>
      )}
      <p className="text-muted-foreground">
        Images stay on this device. The camera stops after one scan or when you close this window.
      </p>
    </div>
  )
}

export function BarcodeField({
  initial = "",
  label = "Barcode",
}: {
  initial?: string
  label?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
      <Input
        label={label}
        placeholder="Scan or enter barcode"
        name="barcode"
        ref={input}
        defaultValue={initial}
        maxLength={64}
      />
      <CameraScan
        kind="barcode"
        compact
        className="mt-[1.625rem]"
        onScan={(value) => {
          // Keep native form.reset() and FormData behavior on repeat item creation.
          if (!input.current) return
          input.current.value = value
          input.current.dispatchEvent(new Event("input", { bubbles: true }))
        }}
      />
    </div>
  )
}

export function ProductionScan() {
  const router = useRouter()
  return (
    <CameraScan
      kind="production"
      onScan={(value) => {
        const path = productionPath(value)
        if (path) router.push(path)
      }}
    />
  )
}
