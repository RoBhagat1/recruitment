import type { Metadata } from "next";
import { Jost } from "next/font/google";
import "./globals.css";

// Jost: a free geometric sans in the spirit of the Futura and Absans faces
// on umaberkeley.com
const jost = Jost({
  variable: "--font-jost",
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
});

export const metadata: Metadata = {
  title: "UMA Recruitment",
  description: "Application grading for the Undergraduate Marketing Association at UC Berkeley",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${jost.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
