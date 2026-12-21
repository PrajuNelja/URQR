import { useState } from "react";
import { ChevronUp, Delete, Keyboard } from "lucide-react";

const QWERTY_ROWS = [
  ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p"],
  ["a", "s", "d", "f", "g", "h", "j", "k", "l"],
  ["z", "x", "c", "v", "b", "n", "m"],
];

const NUMBERS_ROW_1 = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
const NUMBERS_ROW_2 = ["-", "/", ":", ";", "(", ")", "₹", "&", "@", '"'];
const NUMBERS_ROW_3 = [".", ",", "?", "!", "'", "[", "]", "{", "}"];

export interface KitchenTouchKeyboardProps {
  isOpen: boolean;
  onKeyPress: (key: string) => void;
  onBackspace: () => void;
  onClear?: () => void;
  onDone: () => void;
}

export function KitchenTouchKeyboard({
  isOpen,
  onKeyPress,
  onBackspace,
  onClear,
  onDone,
}: KitchenTouchKeyboardProps) {
  const [isShift, setIsShift] = useState(false);
  const [isNumeric, setIsNumeric] = useState(false);

  if (!isOpen) return null;

  const emitChar = (ch: string) => {
    onKeyPress(isShift ? ch.toUpperCase() : ch.toLowerCase());
  };

  return (
    <div
      className="kds-keyboard-dock"
      role="region"
      aria-label="Kitchen menu touch keyboard"
    >
      <div className="kds-kbd-shell">
        {!isNumeric ? (
          <>
            <div className="kds-kbd-row">
              {QWERTY_ROWS[0].map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className="kds-kbd-key"
                  onClick={() => emitChar(ch)}
                >
                  {isShift ? ch.toUpperCase() : ch}
                </button>
              ))}
            </div>
            <div className="kds-kbd-row kds-kbd-row-inset">
              {QWERTY_ROWS[1].map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className="kds-kbd-key"
                  onClick={() => emitChar(ch)}
                >
                  {isShift ? ch.toUpperCase() : ch}
                </button>
              ))}
            </div>
            <div className="kds-kbd-row">
              <button
                type="button"
                className={`kds-kbd-key kds-kbd-special${isShift ? " is-active" : ""}`}
                onClick={() => setIsShift((prev) => !prev)}
                aria-label="Shift"
              >
                <ChevronUp size={17} />
              </button>
              {QWERTY_ROWS[2].map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className="kds-kbd-key"
                  onClick={() => emitChar(ch)}
                >
                  {isShift ? ch.toUpperCase() : ch}
                </button>
              ))}
              <button
                type="button"
                className="kds-kbd-key kds-kbd-special"
                onClick={onBackspace}
                aria-label="Backspace"
              >
                <Delete size={17} />
              </button>
            </div>
            <div className="kds-kbd-row">
              {onClear && (
                <button
                  type="button"
                  className="kds-kbd-key kds-kbd-special"
                  onClick={onClear}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="kds-kbd-key kds-kbd-special"
                onClick={() => setIsNumeric(true)}
              >
                123 / @#
              </button>
              <button
                type="button"
                className="kds-kbd-key kds-kbd-space"
                onClick={() => onKeyPress(" ")}
              >
                Space
              </button>
              <button
                type="button"
                className="kds-kbd-key kds-kbd-done"
                onClick={onDone}
              >
                <Keyboard size={15} />
                <span>Done / Hide</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="kds-kbd-row">
              {NUMBERS_ROW_1.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className="kds-kbd-key"
                  onClick={() => onKeyPress(ch)}
                >
                  {ch}
                </button>
              ))}
            </div>
            <div className="kds-kbd-row kds-kbd-row-inset">
              {NUMBERS_ROW_2.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className="kds-kbd-key"
                  onClick={() => onKeyPress(ch)}
                >
                  {ch}
                </button>
              ))}
            </div>
            <div className="kds-kbd-row">
              <button
                type="button"
                className="kds-kbd-key kds-kbd-special"
                onClick={() => setIsNumeric(false)}
              >
                ABC
              </button>
              {NUMBERS_ROW_3.map((ch) => (
                <button
                  key={ch}
                  type="button"
                  className="kds-kbd-key"
                  onClick={() => onKeyPress(ch)}
                >
                  {ch}
                </button>
              ))}
              <button
                type="button"
                className="kds-kbd-key kds-kbd-special"
                onClick={onBackspace}
                aria-label="Backspace"
              >
                <Delete size={17} />
              </button>
            </div>
            <div className="kds-kbd-row">
              {onClear && (
                <button
                  type="button"
                  className="kds-kbd-key kds-kbd-special"
                  onClick={onClear}
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                className="kds-kbd-key kds-kbd-space"
                onClick={() => onKeyPress(" ")}
              >
                Space
              </button>
              <button
                type="button"
                className="kds-kbd-key kds-kbd-done"
                onClick={onDone}
              >
                <Keyboard size={15} />
                <span>Done / Hide</span>
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
