"use client";

import "./styles/document-button.css";
import type {ButtonHTMLAttributes} from "react";
import {Button} from "./page-header";

/** Acciones de archivo con identidad de formato; independientes de los estados de negocio. */
export function DocumentButton({format,children,...props}:ButtonHTMLAttributes<HTMLButtonElement>&{format:"excel"|"pdf"}){
  return <Button {...props} kind="secondary" className="document-button" data-format={format}>
    {/* Recursos SVG locales con dimensiones fijas; conservar sus colores originales. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={`/brands/${format}.svg`} width={20} height={20} alt="" aria-hidden="true"/>
    <span>{children}</span>
  </Button>;
}
