import { Dog } from './index';

export const name = 'animal';
export class Animal {
  friend() {
    return new Dog();
  }
}
