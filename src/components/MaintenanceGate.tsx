import { getPlatformSettings } from '@/lib/platform-settings';

export default async function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const settings = await getPlatformSettings();

  if (!settings.maintenanceMode) {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center px-6">
      <div className="max-w-lg text-center space-y-4">
        <p className="text-sm uppercase tracking-[0.2em] text-slate-400">BitnBolt</p>
        <h1 className="text-3xl sm:text-4xl font-semibold">We&apos;ll be right back</h1>
        <p className="text-slate-300 leading-relaxed">
          {settings.maintenanceMessage ||
            'The storefront is temporarily under maintenance. Please check back soon.'}
        </p>
      </div>
    </div>
  );
}
