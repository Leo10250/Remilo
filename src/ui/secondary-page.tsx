import type { ComponentProps } from 'react';
import { ContainedBrowseHeader } from './contained-agenda';
import { Page } from './components';
import { useContainedColors } from './contained-style';
import { PresentationProvider } from './theme';

type SecondaryPageProps = Omit<
  ComponentProps<typeof Page>,
  | 'back'
  | 'compact'
  | 'contained'
  | 'containedControls'
  | 'docked'
  | 'header'
  | 'leading'
  | 'virtualList'
> & {
  onBack: () => void;
};

export function SecondaryPage({ title, onBack, actions, ...props }: SecondaryPageProps) {
  const colors = useContainedColors();
  return (
    <PresentationProvider colors={colors}>
      <Page
        {...props}
        title={title}
        contained
        containedControls
        header={
          <ContainedBrowseHeader
            childTitle
            title={title}
            back
            onBack={onBack}
            compactIconActions
            actions={actions}
          />
        }
      />
    </PresentationProvider>
  );
}
