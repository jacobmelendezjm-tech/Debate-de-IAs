import { Anton, Bangers, Geist_Mono, Inter } from "next/font/google"

import "./globals.css"
import { ThemeProvider } from "@/components/theme-provider"
import { cn } from "@/lib/utils";

const inter = Inter({subsets:['latin'],variable:'--font-sans'})

// Póster de anime: Anton para títulos y nombres; Bangers para los gritos de transformación.
// El texto largo sigue en Inter para que se lea bien.
const display = Anton({ weight: "400", subsets: ["latin"], variable: "--font-display" })
const shout = Bangers({ weight: "400", subsets: ["latin"], variable: "--font-shout" })

const fontMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
})

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="es"
      suppressHydrationWarning
      className={cn("antialiased", fontMono.variable, "font-sans", inter.variable, display.variable, shout.variable)}
    >
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  )
}
