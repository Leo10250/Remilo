import type { ComponentProps } from 'react';
import { Page } from './components';

type SecondaryPageProps = Omit<
  ComponentProps<typeof Page>,
  'docked' | 'header' | 'searchBar' | 'tabs' | 'virtualList'
> & {
  onBack: () => void;
};

export function SecondaryPage(props: SecondaryPageProps) {
  return <Page {...props} />;
}
