"use client";

import { useI18n } from "@/i18n/client";
import { renderMsg } from "@/i18n/core";
import { StartChoices } from "../start-choices";
import { Banner } from "../ui";
import type { ShelfApp } from "./use-shelf-app";

/**
 * First screen when there's nothing yet, with the landing page's choices and
 * words: the demo, starting from scratch, or a Discogs collection (yours or a
 * public one). No login wall. After a failed import, the reason comes first
 * and the username is still in the field.
 */
export function Onboarding({ app }: { app: ShelfApp }) {
  const { t } = useI18n();
  const previous = app.status.kind === "onboarding" ? app.status : null;
  return (
    // As far below the header as on the landing page.
    <div className="lg:pt-8">
      <StartChoices
        title={t("onboarding.title")}
        notice={
          previous?.error && (
            <Banner tone="danger" role="alert">
              {renderMsg(t, previous.error)}
            </Banner>
          )
        }
        demo={{ onClick: app.startDemo }}
        onScratch={app.startFromZero}
        onImport={(username) => app.importDiscogs(username)}
        // Both open Clerk's sign-up without an account: they wait for Clerk, and say why when it can't load.
        ready={app.authReady}
        authUnavailable={app.authUnavailable}
        signedIn={app.mode === "remote"}
        initialUsername={previous?.username ?? app.pendingImport ?? ""}
        heroOnSmallScreens={!previous?.error}
      />
    </div>
  );
}
