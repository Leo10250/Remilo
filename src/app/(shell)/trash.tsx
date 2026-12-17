import { RecordsContent } from '../../screens/records';

export default function Trash() {
  return <RecordsContent view="deleted" origin={{ kind: 'trash' }} docked />;
}
