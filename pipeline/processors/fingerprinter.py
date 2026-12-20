import hashlib

class Fingerprinter:
    """
    Produces collision-resistant SHA-256 canonical error fingerprints from sanitized text.
    """
    @staticmethod
    def compute(sanitized_text: str) -> str:
        if not sanitized_text:
            return ""
        return hashlib.sha256(sanitized_text.encode('utf-8')).hexdigest()
