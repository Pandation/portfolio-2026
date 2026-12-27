"use client";

import dynamic from "next/dynamic";

export const Atelier = dynamic(() => import("./atelier-scene"), { ssr: false });
