import { Suspense } from 'react';
import { SimulatorConnect } from '@/components/simulator/SimulatorConnect';

export const metadata = { title: 'Connect simulator' };

export default function SimulatorConnectPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-gray-500">Loading…</p>}>
      <SimulatorConnect />
    </Suspense>
  );
}
