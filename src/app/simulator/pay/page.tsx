import { Suspense } from 'react';
import { SimulatorPay } from '@/components/simulator/SimulatorPay';

export const metadata = { title: 'Pay for simulator modules' };

export default function SimulatorPayPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-sm text-gray-500">Loading…</p>}>
      <SimulatorPay />
    </Suspense>
  );
}
