import { Equals } from 'class-validator';

export class AcceptConsentDto {
  @Equals(true, { message: 'Debe aceptar los Terminos y Condiciones' })
  acceptedTerms!: boolean;

  @Equals(true, { message: 'Debe aceptar la Politica de Privacidad' })
  acceptedPrivacy!: boolean;
}
