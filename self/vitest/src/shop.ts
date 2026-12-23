import { readFileSync } from 'node:fs';
import { charge } from './bank';
import { tick } from './clock';

export class Till {
  opened = tick();

  constructor(readonly name: string) {}

  ring(amount: number): string {
    return `${this.name} ${amount}`;
  }

  get label(): string {
    return `till ${this.name}`;
  }
}

export const buy = (cents: number): string => charge(cents);
export const rules = { free: 5000, list: [1, 2], read: () => 'rules' };
export const receipt = (path: string): string => readFileSync(path, 'utf8');
export default function open(): string {
  return 'open';
}
