import re
from typing import Dict, Any, Optional

class MarkdownPostmortemParser:
    """
    Parses Markdown incident reports into structured fields (symptoms, root cause, remediation, patch diff).
    """
    @staticmethod
    def parse(markdown_text: str, default_source: str = "gitlab") -> Dict[str, Any]:
        # Extract title from H1 or first non-empty line
        title_match = re.search(r'^#\s+(.+)$', markdown_text, re.MULTILINE)
        title = title_match.group(1).strip() if title_match else "Incident Report"

        # Extract root cause section
        root_cause_match = re.search(
            r'(?:##?\s+(?:Root Cause|What Happened|Underlying Cause)[\s\S]*?)(?=##|\Z)',
            markdown_text,
            re.IGNORECASE
        )
        root_cause = root_cause_match.group(0).strip() if root_cause_match else "Root cause not specified in report."

        # Extract remediation section
        remediation_match = re.search(
            r'(?:##?\s+(?:Resolution|Remediation|Mitigation|Action Items)[\s\S]*?)(?=##|\Z)',
            markdown_text,
            re.IGNORECASE
        )
        remediation = remediation_match.group(0).strip() if remediation_match else "Remediation details documented in postmortem."

        # Extract patch or diff code block if present
        diff_match = re.search(r'```(?:diff|patch)\s*\n([\s\S]*?)```', markdown_text, re.IGNORECASE)
        patch_diff = diff_match.group(1).strip() if diff_match else None

        # Extract stack trace or error log code block
        code_blocks = re.findall(r'```(?:[a-zA-Z0-9_\-]+)?\s*\n([\s\S]*?)```', markdown_text)
        stack_trace = code_blocks[0].strip() if code_blocks else ""

        return {
            "title": title,
            "source": default_source,
            "symptoms": markdown_text[:600],
            "stack_trace_raw": stack_trace,
            "root_cause": root_cause,
            "remediation": remediation,
            "patch_diff": patch_diff,
        }
