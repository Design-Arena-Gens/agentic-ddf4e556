import './styles/globals.css';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Telegram Task Bot Control Panel',
  description: 'Monitor tasks captured by the Telegram assistant.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="bg-slate-950 text-slate-100 min-h-screen">
        <main className="max-w-4xl mx-auto py-12 px-6">{children}</main>
      </body>
    </html>
  );
}
