"use client";

import { Routes, Route } from "react-router-dom";
import { SsrShell } from "./ssr-shell";
import GhiduriIndex from "@/views/GhiduriIndex";
import GhidPage from "@/views/GhidPage";
import ProblemeIndex from "@/views/ProblemeIndex";
import ProblemaPage from "@/views/ProblemaPage";
import BlogIndex from "@/views/BlogIndex";
import ArticlePage from "@/views/ArticlePage";

// Pagini de conținut public randate pe server (ghiduri, probleme, blog). Datele articolelor vin din API prin props.
export function ContentPageClient({ path, cms, article = null, posts = null }) {
  return (
    <SsrShell path={path} cms={cms}>
      <Routes>
        <Route path="/ghiduri" element={<GhiduriIndex />} />
        <Route path="/ghiduri/:slug" element={<GhidPage />} />
        <Route path="/probleme-casa" element={<ProblemeIndex />} />
        <Route path="/probleme-casa/:slug" element={<ProblemaPage />} />
        <Route path="/blog" element={<BlogIndex initialPosts={posts} />} />
        <Route path="/blog/:slug" element={<ArticlePage initialArticle={article} />} />
      </Routes>
    </SsrShell>
  );
}
