import { RecordsContent } from '../../screens/records';

export default function Completed() {
  return <RecordsContent view="completed" origin={{ kind: 'completed' }} docked />;
}
