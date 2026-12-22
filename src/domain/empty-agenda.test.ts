import { describe, expect, it } from 'vitest';
import { agendaEmptyMessage } from './empty-agenda';
const empty = {
  native: true,
  scoped: false,
  view: 'agenda',
  searching: false,
  optionalFilters: 0,
  items: 0,
  total: 0,
  success: true,
  fetching: false,
  error: false,
  placeholder: false,
};
describe('genuine empty Agenda', () => {
  it('shows the empty Agenda message only for a successful unconstrained native result', () => {
    expect(agendaEmptyMessage(empty)).toBe('m_057d33f49512');
    expect(agendaEmptyMessage({ ...empty, native: false })).toBe('m_2ff2d9a672c5');
    expect(agendaEmptyMessage({ ...empty, scoped: true })).toBe('m_284f8a392982');
    expect(agendaEmptyMessage({ ...empty, view: 'today' })).toBe('m_fc926e22caaa');
    expect(agendaEmptyMessage({ ...empty, view: 'upcoming' })).toBe('m_e22b01420e5f');
    expect(agendaEmptyMessage({ ...empty, searching: true })).toBe('ui_search_empty');
    expect(agendaEmptyMessage({ ...empty, optionalFilters: 1 })).toBe('m_75bf15d2c28d');
    for (const patch of [
      { items: 1 },
      { total: 1 },
      { total: undefined },
      { success: false },
      { fetching: true },
      { error: true },
      { placeholder: true },
    ])
      expect(agendaEmptyMessage({ ...empty, ...patch })).toBeUndefined();
  });
  it('does not mistake collapsed or partially loaded content for an empty dataset', () => {
    expect(agendaEmptyMessage({ ...empty, total: 50 })).toBeUndefined();
    expect(agendaEmptyMessage({ ...empty, items: 3, total: 50 })).toBeUndefined();
  });
});
