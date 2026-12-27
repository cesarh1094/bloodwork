import { size } from './quick';

it('knows small from big', () => {
  expect([size(2), size(3), size(4)]).toEqual(['small', 'small', 'big']);
});
