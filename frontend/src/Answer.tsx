import Markdown from "react-markdown";
import gfm from "remark-gfm";
import highlight from "rehype-highlight";
import "highlight.js/styles/github-dark.css";
export default function Answer({ content }: { content: string }) {
  return (
    <Markdown
      remarkPlugins={[gfm]}
      rehypePlugins={[highlight]}
      disallowedElements={["img"]}
    >
      {content}
    </Markdown>
  );
}
