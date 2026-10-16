import { TooltipProvider } from "@/components/ui/tooltip";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "@jeremie/chat-ui/styles.css";
import { Geist } from "next/font/google";
import { cn } from "@/lib/utils";

const geist = Geist({subsets:['latin'],variable:'--font-sans'});

export const metadata: Metadata = {
  title: "Relational AI chat lab — Vercel AI SDK baseline",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" className={cn("font-sans", geist.variable)}>
      <body><TooltipProvider>{children}</TooltipProvider></body>
    </html>
  );
}
