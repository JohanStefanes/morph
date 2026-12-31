"use client"

import { Toaster as Sonner, type ToasterProps } from "sonner"

/** Toasts render through `notify()` (lib/notify.tsx); this only positions and stacks them. */
const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      position="top-center"
      offset={24}
      mobileOffset={{ top: "max(16px, env(safe-area-inset-top))" }}
      gap={8}
      visibleToasts={3}
      swipeDirections={["left", "right", "top"]}
      className="toaster group"
      {...props}
    />
  )
}

export { Toaster }
