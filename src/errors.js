/** An expected refusal. `code` is stable, for the app to choose its own words. */
export class ProspectingError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
