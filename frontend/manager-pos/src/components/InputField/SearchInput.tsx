import { forwardRef } from "react";
import { Search, X } from "lucide-react";

import type { SearchInputProps } from "./InputField.types";
import { SEARCH_CLEAR_BUTTON } from "./InputField.config";
import { InputField } from "./InputField";

export const SearchInput = forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      placeholder = "Search items",
      value,
      onClear,
      onChange,
      fieldSize = "md",
      shortcutHint,
      endAdornment,
      className = "",
      ...rest
    },
    ref
  ) => {
    const hasValue = typeof value === "string" && value.length > 0;
    const hasClear = hasValue && Boolean(onClear || onChange);

    const handleClear = (e?: React.MouseEvent) => {
      e?.preventDefault();
      e?.stopPropagation();
      onClear?.();
      if (onChange) {
        const event = {
          target: { value: "" },
        } as React.ChangeEvent<HTMLInputElement>;
        onChange(event);
      }
    };

    const standardRightIcon = hasClear ? (
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleClear}
        aria-label="Clear search"
        title="Clear search"
        className={`${SEARCH_CLEAR_BUTTON}`}
      >
        <X size={16} />
      </button>
    ) : !hasValue && shortcutHint ? (
      <kbd className="text-[10px] font-sans font-semibold text-text-secondary bg-surface-alt px-1.5 py-0.5 rounded border border-border">
        {shortcutHint}
      </kbd>
    ) : undefined;

    const resolvedRightIcon = endAdornment ? (
      <div className="flex items-center gap-1 -mr-1.5">
        {hasClear && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleClear}
            aria-label="Clear search"
            title="Clear search"
            className="w-6 h-6 flex items-center justify-center rounded-sm text-text-secondary dark:text-[#BFAEA0] hover:text-text dark:hover:text-white transition-colors cursor-pointer"
          >
            <X size={15} />
          </button>
        )}
        {!hasValue && shortcutHint && (
          <kbd className="text-[10px] font-sans font-semibold text-text-secondary bg-surface-alt px-1.5 py-0.5 rounded border border-border">
            {shortcutHint}
          </kbd>
        )}
        {endAdornment}
      </div>
    ) : (
      standardRightIcon
    );

    return (
      <InputField
        ref={ref}
        type="text"
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        fieldSize={fieldSize}
        autoComplete="off"
        leftIcon={
          <Search
            size={18}
            aria-hidden="true"
            className="text-text-secondary"
          />
        }
        rightIcon={resolvedRightIcon}
        className={`[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden [&::-ms-clear]:hidden ${
          endAdornment && hasClear ? "!pr-16" : endAdornment ? "!pr-10" : ""
        } ${className}`.trim()}
        {...rest}
      />
    );
  }
);

SearchInput.displayName = "SearchInput";

export default SearchInput;