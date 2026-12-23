import { open } from '@/door';

it('follows the alias and loads the setup file', () => {
  (expect(open()) as unknown as { toBeOpen(): void }).toBeOpen();
});

it('starts with clean mocks', () => {
  expect(open).not.toHaveBeenCalled();
});
