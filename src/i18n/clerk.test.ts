import { describe, expect, it } from "vitest";
import { clerkLocalization } from "./clerk";

describe("clerkLocalization", () => {
  it("keeps Clerk's own English, except a sign-up subtitle that says why to sign up", () => {
    expect(clerkLocalization("en")).toEqual({ signUp: { start: { subtitle: "Save your shelf and open it on any device." } } });
  });

  it("gives Clerk's sign-up, sign-in, and account menu in Spanish and Portuguese", () => {
    const es = clerkLocalization("es");
    expect(es.locale).toBe("es");
    expect(es.signUp?.start).toMatchObject({ title: "Crea tu cuenta", actionText: "¿Ya tienes una cuenta?", actionLink: "Inicia sesión" });
    expect(es.formFieldLabel__emailAddress).toBe("Correo electrónico");
    expect(es.formButtonPrimary).toBe("Continuar");
    expect(es.userButton).toMatchObject({ action__manageAccount: "Administrar cuenta", action__signOut: "Cerrar sesión" });

    const pt = clerkLocalization("pt");
    expect(pt.locale).toBe("pt-BR");
    expect(pt.signUp?.start?.title).toBe("Crie sua conta");
    expect(pt.dividerText).toBe("ou");
    expect(pt.unstable__errors?.form_identifier_not_found).toBe("Não encontramos sua conta.");
  });

  it("leaves the app's name and the provider for Clerk to fill in", () => {
    expect(clerkLocalization("es").signIn?.start?.title).toBe("Inicia sesión en {{applicationName}}");
    expect(clerkLocalization("pt").socialButtonsBlockButton).toBe("Continuar com {{provider|titleize}}");
  });

  it("says the password's rules in Spanish and Portuguese while it's typed, with the length left for Clerk", () => {
    // Clerk writes the prefix, then the rules the password misses as a list, then a full stop.
    expect(clerkLocalization("es").unstable__errors?.passwordComplexity).toEqual({
      sentencePrefix: "Tu contraseña debe tener",
      minimumLength: "{{length}} caracteres o más",
      maximumLength: "menos de {{length}} caracteres",
      requireNumbers: "un número",
      requireLowercase: "una letra minúscula",
      requireUppercase: "una letra mayúscula",
      requireSpecialCharacter: "un carácter especial",
    });
    expect(clerkLocalization("es").unstable__errors?.zxcvbn?.goodPassword).toBe("Tu contraseña cumple con todos los requisitos.");
    const pt = clerkLocalization("pt").unstable__errors;
    expect(pt?.passwordComplexity?.sentencePrefix).toBe("Sua senha deve ter");
    expect(pt?.passwordComplexity?.minimumLength).toBe("{{length}} caracteres ou mais");
    expect(pt?.zxcvbn?.goodPassword).toBe("Sua senha atende a todos os requisitos.");
    expect(pt?.form_password_pwned__sign_in).toBe("Esta senha apareceu em um vazamento de dados e não pode ser usada. Redefina sua senha.");
    expect(clerkLocalization("pt").lastAuthenticationStrategy).toBe("Usado da última vez");
  });
});
