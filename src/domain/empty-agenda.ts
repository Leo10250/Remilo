export function agendaEmptyMessage(state: {
  native: boolean;
  scoped: boolean;
  view: string;
  searching: boolean;
  optionalFilters: number;
  items: number;
  total?: number;
  success: boolean;
  fetching: boolean;
  error: boolean;
  placeholder: boolean;
}) {
  if (!state.native) return 'm_2ff2d9a672c5';
  if (state.searching) return 'ui_search_empty';
  if (state.optionalFilters) return 'm_75bf15d2c28d';
  if (state.view === 'today') return 'm_fc926e22caaa';
  if (state.view === 'upcoming') return 'm_e22b01420e5f';
  if (state.scoped) return 'm_284f8a392982';
  if (
    state.view === 'agenda' &&
    state.success &&
    !state.fetching &&
    !state.error &&
    !state.placeholder &&
    state.items === 0 &&
    state.total === 0
  )
    return 'm_057d33f49512';
}
