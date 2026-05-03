import React, { useEffect, useRef } from "react";

export default function Popup({
  title,
  onClose,
  width = 320,
  ignoreRef,
  children,
}: {
  title: string;
  onClose: () => void;
  width?: number;
  ignoreRef?: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current && !ref.current.contains(target) &&
          !(ignoreRef?.current && ignoreRef.current.contains(target))) {
        onClose();
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [onClose, ignoreRef]);

  return (
    <div
      ref={ref}
      style={{
        position: "absolute",
        top: 60,
        right: 12,
        width: `min(${width}px, calc(100vw - 24px))`,
        maxHeight: "calc(100vh - 80px)",
        overflowY: "auto",
        background: "#13131d",
        border: "1px solid #222",
        borderRadius: 8,
        padding: 16,
        fontFamily: "'Helvetica Neue', sans-serif",
        boxShadow: "0 8px 32px rgba(0,0,0,0.5)",
        zIndex: 1001,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
      className="topbar-popup"
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div style={{ color: "#99a", fontSize: "0.75rem", textTransform: "uppercase", letterSpacing: "0.1em" }}>
          {title}
        </div>
        <button
          onClick={onClose}
          style={{ background: "none", border: "none", color: "#667", cursor: "pointer", fontSize: "1rem", padding: 0, lineHeight: 1 }}
        >
          ✕
        </button>
      </div>
      {children}
    </div>
  );
}
