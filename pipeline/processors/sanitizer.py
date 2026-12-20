import re

class Sanitizer:
    """
    Deterministic telemetry scrubber: removes volatile runtime noise
    like timestamps, hex pointers, UUIDs, and IPs so crashes share an invariant structure.
    """
    TIMESTAMP_REGEX = re.compile(
        r'\b\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\b'
    )
    UNIX_TIMESTAMP_REGEX = re.compile(r'\b(?:1[5-7]\d{8}(?:\.\d+)?)\b')
    HEX_ADDR_REGEX = re.compile(r'\b0x[0-9a-fA-F]{6,16}\b')
    UUID_REGEX = re.compile(
        r'\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b'
    )
    IP_REGEX = re.compile(r'\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b')
    LINE_NO_REGEX = re.compile(r'(:\d+)(:\d+)?(?=[\s)\]]|$)')

    @classmethod
    def sanitize(cls, text: str) -> str:
        if not text:
            return ""

        cleaned = text
        cleaned = cls.TIMESTAMP_REGEX.sub("<TIMESTAMP>", cleaned)
        cleaned = cls.UNIX_TIMESTAMP_REGEX.sub("<TIMESTAMP>", cleaned)
        cleaned = cls.HEX_ADDR_REGEX.sub("<HEX_ADDR>", cleaned)
        cleaned = cls.UUID_REGEX.sub("<UUID>", cleaned)
        cleaned = cls.IP_REGEX.sub("<IP_ADDR>", cleaned)
        cleaned = cls.LINE_NO_REGEX.sub(":<LINE>", cleaned)

        # Normalize line endings and whitespace
        lines = [line.strip() for line in cleaned.splitlines() if line.strip()]
        return "\n".join(lines)
