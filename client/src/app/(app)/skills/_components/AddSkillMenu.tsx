/* AddSkillMenu — the "Add Skill" button: create from scratch (modal) or import a file
   (drawer). Used on the Skills list and in the Skill Editor's side list. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Dropdown } from "@devdigest/ui";
import { CreateSkillModal } from "./CreateSkillModal/CreateSkillModal";
import { ImportDrawer } from "./ImportDrawer/ImportDrawer";

const MENU_WIDTH = 220;

export function AddSkillMenu() {
  const t = useTranslations("skills");
  const [dialog, setDialog] = React.useState<"create" | "import" | null>(null);
  const close = () => setDialog(null);
  return (
    <>
      <Dropdown
        width={MENU_WIDTH}
        align="right"
        trigger={(props) => (
          <Button {...props} kind="primary" size="sm" icon="Plus" iconRight="ChevronDown">
            {t("page.addSkill")}
          </Button>
        )}
        items={[
          { label: t("page.menu.create"), icon: "Edit", onClick: () => setDialog("create") },
          { label: t("page.menu.fromFile"), icon: "Upload", onClick: () => setDialog("import") },
        ]}
      />
      {dialog === "create" && <CreateSkillModal onClose={close} />}
      {dialog === "import" && <ImportDrawer onClose={close} />}
    </>
  );
}
