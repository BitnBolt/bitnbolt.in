import Link from 'next/link';
import { access } from 'fs/promises';
import path from 'path';

export const metadata = {
  title: 'IoT Kit Simulator',
  description: 'Download the BitnBolt IoT Kit Simulator for Windows.',
};

async function installerReady() {
  try {
    await access(path.join(process.cwd(), 'public', 'downloads', 'BitnBolt-IoT-Simulator-Setup.exe'));
    return true;
  } catch {
    return false;
  }
}

export default async function SimulatorDownloadPage() {
  const ready = await installerReady();
  return (
    <main className="mx-auto max-w-3xl px-4 py-16">
      <p className="text-sm font-semibold uppercase tracking-wide text-blue-600">BitnBolt</p>
      <h1 className="mt-2 text-3xl font-bold text-gray-900">IoT Kit Simulator</h1>
      <p className="mt-4 text-base leading-relaxed text-gray-600">
        Install the Windows app, sign in with your BitnBolt account, and unlock the modules you want.
        You do not need to install Python.
      </p>
      <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm text-gray-700">
        <li>Download and install the app.</li>
        <li>Open it and click Login with BitnBolt.</li>
        <li>Choose modules, pay, and start learning.</li>
      </ol>
      {ready ? (
        <a
          href="/downloads/BitnBolt-IoT-Simulator-Setup.exe"
          className="mt-8 inline-flex rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white"
        >
          Download for Windows
        </a>
      ) : (
        <p className="mt-8 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The Windows installer is not published on this server yet.
        </p>
      )}
      <p className="mt-6 text-sm text-gray-500">
        Already installed? Open the app and use Login with BitnBolt.{' '}
        <Link href="/iot-kit" className="text-blue-600">
          See the physical kit
        </Link>
      </p>
    </main>
  );
}
