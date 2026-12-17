import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import Kitchen from "./Kitchen";
import "../../manager-pos/src/Styles/theme.css";
import "../../manager-pos/src/Styles/base.css";
import "../../manager-pos/src/Styles/typography.css";
import "../../manager-pos/src/Styles/components.css";
import "../../manager-pos/src/Styles/Dashboard.css";
import "../../manager-pos/src/Styles/PosNavigation.css";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("The kitchen app root element is missing.");

createRoot(root).render(
  <StrictMode>
    <Kitchen />
  </StrictMode>,
);
