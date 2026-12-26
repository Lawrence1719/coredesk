"use client"

import { Button } from "@coredesk/ui/button"
import { Dialog, DialogTrigger, ModalContent } from "@coredesk/ui/sheet"
import { Printer, QrCode } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
import { createPortal } from "react-dom"

export function CardQR({ token }: { token: string }) {
  return (
    <QRCodeSVG
      value={token}
      title="Member card QR code"
      size={196}
      level="M"
      marginSize={4}
      className="mx-auto h-auto max-w-full rounded-md"
    />
  )
}

type Label = { name: string; reference: string; value: string }

function LabelPreview({ name, reference, value }: Label) {
  const label = (
    <div className="mx-auto grid max-w-64 justify-items-center gap-1 rounded-md bg-white p-3 text-center text-black wrap-anywhere print:w-[52mm] print:p-0">
      <strong>{name}</strong>
      <QRCodeSVG
        title="Label QR code"
        value={value}
        size={196}
        marginSize={4}
        level="M"
        className="h-auto max-w-full print:w-[35mm]"
      />
      <span className="font-mono text-sm">{reference}</span>
    </div>
  )
  return (
    <>
      {label}
      {createPortal(
        <div data-print-label="" aria-hidden="true" className="hidden print:block">
          {label}
        </div>,
        document.body,
      )}
    </>
  )
}

export function QRLabel({ compact, ...label }: Label & { compact?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant={compact ? "quiet" : "ghost"}
          size={compact ? "sm" : "md"}
          className="w-fit"
        >
          <QrCode /> QR label
        </Button>
      </DialogTrigger>
      <ModalContent
        title="QR label"
        icon={<QrCode />}
        footer={
          <Button type="button" onClick={() => window.print()}>
            <Printer /> Print label
          </Button>
        }
      >
        <LabelPreview {...label} />
      </ModalContent>
    </Dialog>
  )
}
