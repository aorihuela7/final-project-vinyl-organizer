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
});
