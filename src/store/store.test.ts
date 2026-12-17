import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backup } from './store';

/** Una scheda del browser: modulo nuovo, stesso localStorage. */
async function openTab() {
  vi.resetModules();
  return import('./store');
}

/** Il browser avvisa le altre schede di un salvataggio; jsdom, con una finestra sola, no. */
const otherTabSaved = () => window.dispatchEvent(new StorageEvent('storage', { key: 'turni2:services' }));

const version = { id: 'v', name: 'Versione 1', createdAt: '', updatedAt: '', assignments: [] };

beforeEach(() => localStorage.clear());
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('salvataggio', () => {
  it('due schede aperte non si cancellano le modifiche', async () => {
    const a = await openTab();
    a.createService('TI', 'ti');
    const b = await openTab();
    a.updateMonth('2026-12', m => ({ ...m, requests: { d1: { '2026-12-01': 'F' } } }));
    otherTabSaved();
    b.updateMonth('2026-12', m => ({ ...m, requests: { ...m.requests, d2: { '2026-12-05': 'F' } } }));
    const saved = (await openTab()).getState().months['2026-12'].requests;
    expect(Object.keys(saved).sort()).toEqual(['d1', 'd2']);
  });

  it('cambiare la configurazione non tocca i mesi già passati', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 17), toFake: ['Date'] });
    const s = await openTab();
    s.createService('TI', 'ti');
    const before = s.getState().config!;
    for (const key of ['2026-11', '2026-12']) s.updateMonth(key, m => ({ ...m, versions: [version] }));
    s.updateConfig(c => ({ ...c, shiftTypes: [] }));
    const { months, config } = (await openTab()).getState();
    expect(config!.shiftTypes).toEqual([]);
    expect(months['2026-11'].config!.shiftTypes).toEqual(before.shiftTypes);
    expect(months['2026-12'].config).toBeUndefined();
  });
});

describe('backup', () => {
  async function withData() {
    const s = await openTab();
    s.createService('TI', 'ti');
    s.updateMonth('2026-12', m => ({ ...m, versions: [version], requests: { d1: { '2026-12-01': 'F' } } }));
    return s;
  }

  it('esportato e reimportato restituisce gli stessi dati', async () => {
    const backup = JSON.parse(JSON.stringify((await withData()).exportBackup())) as Backup;
    localStorage.clear();
    const s = await openTab();
    expect(s.importBackup(backup)).toBe(1);
    const again = (await openTab()).exportBackup();
    expect(again.services[0].config).toEqual(backup.services[0].config);
    expect(again.services[0].months).toEqual(backup.services[0].months);
  });

  it('un file rovinato o lo spazio esaurito non lasciano dati a metà', async () => {
    const s = await withData();
    const backup = s.exportBackup();
    const keys = () => Object.keys(localStorage).sort();
    const before = keys();

    const broken = { ...backup, services: [backup.services[0], { config: {} }] } as unknown as Backup;
    expect(() => s.importBackup(broken)).toThrow(/non ho importato nulla/);
    expect(keys()).toEqual(before);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.includes(':m:')) throw new Error('quota');
      setItem.call(this, k, v);
    });
    expect(() => s.importBackup(backup)).toThrow(/Spazio/);
    expect(keys()).toEqual(before);
    expect(s.getState().services).toHaveLength(1);
  });
});
