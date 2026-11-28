export class ErreurApplicative extends Error {
  constructor(statut, message, details = {}) {
    super(message);
    this.name = 'ErreurApplicative';
    this.statut = statut;
    this.details = details;
  }
}

export const erreurValidation = (message, details = {}) =>
  new ErreurApplicative(400, message, details);

export const erreurAuthentification = (message) =>
  new ErreurApplicative(401, message);

export const erreurInterdit = (message) =>
  new ErreurApplicative(403, message);

export const erreurIntrouvable = (message, details = {}) =>
  new ErreurApplicative(404, message, details);

export const erreurConflit = (message, details = {}) =>
  new ErreurApplicative(409, message, details);
