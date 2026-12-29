import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Kitchen from "./Kitchen";
import "../../manager-pos/src/styles/theme.css";
import "../../manager-pos/src/styles/base.css";
import "../../manager-pos/src/styles/typography.css";
import "../../manager-pos/src/styles/components.css";
import "../../manager-pos/src/styles/Dashboard.css";
import "../../manager-pos/src/styles/PosNavigation.css";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("The kitchen app root element is missing.");

createRoot(root).render(
  <StrictMode>
    <Kitchen />
  </StrictMode>,
);
