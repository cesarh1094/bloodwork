export let ticks = 0;
export const tick = (): number => (ticks += 1);
export default class Clock {
  constructor(private readonly start: Date, public label = 'clock') {}
  since(): number {
    return Date.now() - this.start.getTime();
  }
}
