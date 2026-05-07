import React, { forwardRef } from "react";

const baseStyle: React.CSSProperties = {
  width: 44,
  height: 44,
  borderRadius: "50%",
  background: "rgba(255,255,255,0.08)",
  border: "1px solid rgba(255,255,255,0.15)",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  transition: "background 0.15s",
  padding: 0,
};

const RoundButton = forwardRef<HTMLButtonElement, React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function RoundButton({ style, children, ...rest }, ref) {
    return (
      <button ref={ref} style={{ ...baseStyle, ...style }} {...rest}>
        {children}
      </button>
    );
  }
);

export default RoundButton;
