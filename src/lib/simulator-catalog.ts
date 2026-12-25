export const SIMULATOR_MODULES = [
  {
    id: 'lab',
    name: 'Embedded Lab',
    includesLab: true,
    summary: 'Board, wiring, kit projects, sensors and actuators.',
  },
  {
    id: 'c',
    name: 'C Learning',
    includesLab: true,
    summary: 'C course, C guides and Module 1 lessons. Includes the lab board.',
  },
  {
    id: 'py',
    name: 'Python Learning',
    includesLab: true,
    summary: 'Python course, inspector and MicroPython on the ESP32. Includes the lab board.',
  },
  {
    id: 'web',
    name: 'Web Dev',
    includesLab: true,
    summary: 'Web guides, ESP32 web projects and the built-in browser. Includes the lab board.',
  },
  {
    id: 'full',
    name: 'Full Access',
    includesLab: true,
    summary: 'Every module in the simulator.',
  },
] as const;

export type SimulatorModuleId = (typeof SIMULATOR_MODULES)[number]['id'];

export const SIMULATOR_MODULE_IDS = SIMULATOR_MODULES.map((m) => m.id);

/** Placeholder prices in INR. Admin can change them. Not final selling prices. */
export const PLACEHOLDER_PRICES: Record<SimulatorModuleId, number> = {
  lab: 499,
  c: 299,
  py: 299,
  web: 299,
  full: 999,
};

export function isSimulatorModule(value: unknown): value is SimulatorModuleId {
  return typeof value === 'string' && (SIMULATOR_MODULE_IDS as string[]).includes(value);
}

/** Courses need the board, so owning any course also unlocks Embedded Lab. */
export function expandModules(owned: string[]): SimulatorModuleId[] {
  const set = new Set(owned.filter(isSimulatorModule));
  if (set.has('full')) return ['lab', 'c', 'py', 'web', 'full'];
  if (set.has('c') || set.has('py') || set.has('web')) set.add('lab');
  return SIMULATOR_MODULE_IDS.filter((id) => set.has(id));
}

export function modulesToGrant(requested: string[], alreadyOwned: string[]): SimulatorModuleId[] {
  const owned = new Set(expandModules(alreadyOwned));
  if (owned.has('full')) return [];
  const wanted = [...new Set(requested.filter(isSimulatorModule))];
  if (wanted.includes('full')) return ['full'];
  return wanted.filter((id) => !owned.has(id));
}
