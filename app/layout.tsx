import type { Metadata } from "next";
import "./globals.css";
import { Inter as FontSans } from "next/font/google";
import { cn } from "@/utils/cn";

const fontSans = FontSans({
  subsets: ["latin"],
  variable: "--font-sans",
});
export const metadata: Metadata = {
  title: {
    default: "Serverless Creed — Learn AWS by doing",
    template: "%s | Serverless Creed",
  },
  description:
    "Free, hands-on courses for Amazon DynamoDB, Amazon S3, the AWS CDK and AWS IAM, with a verifiable certificate at the end. Serverless Creed also builds Buckets (for Amazon S3) and Tables (for Amazon DynamoDB), desktop clients for the same services.",
  icons: {
    icon: "/logo.jpeg",
    shortcut: "/logo.jpeg",
    apple: "/logo.jpeg",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <style>{`
          html.css-loading body { visibility: hidden; }
          html.css-ready body { visibility: visible; }
        `}</style>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              document.documentElement.classList.add('css-loading');
              var revealPage = function () {
                document.documentElement.classList.remove('css-loading');
                document.documentElement.classList.add('css-ready');
              };
              if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', revealPage, { once: true });
              } else {
                revealPage();
              }
              window.setTimeout(revealPage, 1500);
            `,
          }}
        />
      </head>
      <body
        className={cn(
          "min-h-screen bg-background font-sans antialiased",
          fontSans.variable
        )}
      >
        {children}
      </body>
    </html>
  );
}
