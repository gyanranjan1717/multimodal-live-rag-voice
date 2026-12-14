import os
import re
from typing import List, Optional

from langchain_text_splitters import RecursiveCharacterTextSplitter
from langchain_community.document_loaders import (
    CSVLoader,
    Docx2txtLoader,
    PyPDFLoader,
    TextLoader,
    UnstructuredFileLoader,
)
from langchain_core.documents import Document

_HEADER_RE = re.compile(
    r"^(?:#{1,6}\s+.+|(?:\d+\.)+\s+[A-Z].+|[A-Z][A-Z0-9\s\-:]{4,60})$"
)


def _extract_sections(text: str) -> List[tuple[str, str]]:
    """Split text into (section_header, section_body) pairs using markdown/heading cues."""
    lines = text.splitlines()
    sections: List[tuple[str, List[str]]] = []
    current_header = "General"
    current_lines: List[str] = []

    for line in lines:
        stripped = line.strip()
        if stripped and _HEADER_RE.match(stripped):
            if current_lines:
                body = "\n".join(current_lines).strip()
                if body:
                    sections.append((current_header, body))
                current_lines = []
            current_header = stripped.lstrip("#").strip()
        else:
            current_lines.append(line)

    if current_lines:
        body = "\n".join(current_lines).strip()
        if body:
            sections.append((current_header, body))

    return sections or [("General", text)]


def chunk_documents_header_aware(
    documents: List[Document],
    original_filename: Optional[str] = None,
    chunk_size: int = 900,
    chunk_overlap: int = 180,
) -> List[Document]:
    """Split documents into header-aware chunks while preserving source and section metadata."""
    splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        length_function=len,
    )

    chunks: List[Document] = []
    chunk_idx = 0

    for doc in documents:
        base_meta = dict(doc.metadata or {})
        if original_filename:
            base_meta["source"] = original_filename
        elif "source" in base_meta:
            base_meta["source"] = os.path.basename(str(base_meta["source"]))

        for section_header, section_body in _extract_sections(doc.page_content):
            section_doc = Document(
                page_content=section_body,
                metadata={**base_meta, "section_header": section_header},
            )
            for split_doc in splitter.split_documents([section_doc]):
                split_doc.metadata["chunk_index"] = chunk_idx
                chunks.append(split_doc)
                chunk_idx += 1

    return chunks


def parse_file(
    file_path: str,
    file_type: str,
    original_filename: Optional[str] = None,
) -> List[Document]:
    """Parses a file based on its type and returns header-aware Document chunks."""
    file_type = file_type.lower().strip(".")

    loader_map = {
        "pdf": PyPDFLoader,
        "docx": Docx2txtLoader,
        "doc": Docx2txtLoader,
        "txt": TextLoader,
        "csv": CSVLoader,
        "md": TextLoader,
    }

    loader_class = loader_map.get(file_type)

    if loader_class:
        if file_type in ["txt", "csv", "md"]:
            loader = loader_class(file_path, encoding="utf-8")
        else:
            loader = loader_class(file_path)
    else:
        loader = UnstructuredFileLoader(file_path)

    documents = loader.load()
    return chunk_documents_header_aware(
        documents,
        original_filename=original_filename or os.path.basename(file_path),
    )
