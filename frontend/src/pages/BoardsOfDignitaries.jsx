import { PeopleDirectory } from './OfficeBearers';

const DIGNITARY_GROUPS = [
  ['leadership', 'Chairpersons, Managing Directors and Wholetime Directors'],
  ['general_manager', 'General Managers (A & HR)'],
  ['company_secretary', 'Company Secretaries'],
];

export default function BoardsOfDignitaries() {
  return <PeopleDirectory title="Boards of Dignitaries" groups={DIGNITARY_GROUPS} emptyMessage="Dignitaries will be listed here soon." />;
}
