//! Codon translation across NCBI translation tables {1, 2, 4, 5, 11}.
//! Any other genetic code id is rejected explicitly with
//! `UnknownGeneticCode` rather than silently falling back.

use crate::errors::BioCoreError;
use serde::Serialize;

pub const STANDARD_GENETIC_CODE: u32 = 1;
pub const IMPLEMENTED_GENETIC_CODES: &[u32] = &[1, 2, 4, 5, 11];

const CODE_1_TABLE: &[u8; 64] = b"KNKNTTTTRSRSIIMIQHQHPPPPRRRRLLLLEDEDAAAAGGGGVVVV*Y*YSSSS*CWCLFLF";
const CODE_2_TABLE: &[u8; 64] = b"KNKNTTTT*S*SMIMIQHQHPPPPRRRRLLLLEDEDAAAAGGGGVVVV*Y*YSSSSWCWCLFLF";
const CODE_4_TABLE: &[u8; 64] = b"KNKNTTTTRSRSIIMIQHQHPPPPRRRRLLLLEDEDAAAAGGGGVVVV*Y*YSSSSWCWCLFLF";
const CODE_5_TABLE: &[u8; 64] = b"KNKNTTTTSSSSMIMIQHQHPPPPRRRRLLLLEDEDAAAAGGGGVVVV*Y*YSSSSWCWCLFLF";
const CODE_11_TABLE: &[u8; 64] =
    b"KNKNTTTTRSRSIIMIQHQHPPPPRRRRLLLLEDEDAAAAGGGGVVVV*Y*YSSSS*CWCLFLF";

fn codon_table(genetic_code_id: u32) -> Option<&'static [u8; 64]> {
    match genetic_code_id {
        1 => Some(CODE_1_TABLE),
        2 => Some(CODE_2_TABLE),
        4 => Some(CODE_4_TABLE),
        5 => Some(CODE_5_TABLE),
        11 => Some(CODE_11_TABLE),
        _ => None,
    }
}

/// Bitmask of concrete DNA bases (`A=0, C=1, G=2, T=3`) represented by an IUPAC nucleotide.
fn iupac_mask(base: u8) -> Option<u8> {
    match base {
        b'A' => Some(0b0001),
        b'C' => Some(0b0010),
        b'G' => Some(0b0100),
        b'T' | b'U' => Some(0b1000),
        b'R' => Some(0b0101), // A | G
        b'Y' => Some(0b1010), // C | T
        b'S' => Some(0b0110), // C | G
        b'W' => Some(0b1001), // A | T
        b'K' => Some(0b1100), // G | T
        b'M' => Some(0b0011), // A | C
        b'B' => Some(0b1110), // C | G | T
        b'D' => Some(0b1101), // A | G | T
        b'H' => Some(0b1011), // A | C | T
        b'V' => Some(0b0111), // A | C | G
        b'N' => Some(0b1111), // A | C | G | T
        _ => None,
    }
}

fn translate_codon(codon: &[u8], table: &[u8; 64]) -> Result<Option<char>, BioCoreError> {
    let m0 = iupac_mask(codon[0]).ok_or(BioCoreError::InvalidCharacter)?;
    let m1 = iupac_mask(codon[1]).ok_or(BioCoreError::InvalidCharacter)?;
    let m2 = iupac_mask(codon[2]).ok_or(BioCoreError::InvalidCharacter)?;

    let mut unanimous: Option<u8> = None;
    for b0 in 0..4usize {
        if (m0 & (1 << b0)) == 0 {
            continue;
        }
        for b1 in 0..4usize {
            if (m1 & (1 << b1)) == 0 {
                continue;
            }
            for b2 in 0..4usize {
                if (m2 & (1 << b2)) == 0 {
                    continue;
                }
                let aa = table[b0 * 16 + b1 * 4 + b2];
                match unanimous {
                    None => unanimous = Some(aa),
                    Some(prev) if prev == aa => {}
                    Some(_) => return Ok(None),
                }
            }
        }
    }
    Ok(unanimous.map(|b| b as char))
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TranslationResult {
    pub protein: String,
    pub genetic_code_id: u32,
    pub frame: u8,
    pub warnings: Vec<String>,
    pub codons: usize,
    pub trailing_bases: usize,
}

/// Translate a DNA coding sequence.  `frame` is 0..2.  Ambiguous codons are
/// reported as `X` with a warning; partial trailing codons are dropped with a
/// warning rather than padded.  Internal stops are kept (`*`) and flagged.
pub fn translate_sequence(
    sequence: &[u8],
    genetic_code_id: u32,
    frame: u8,
) -> Result<TranslationResult, BioCoreError> {
    let table = codon_table(genetic_code_id).ok_or(BioCoreError::UnknownGeneticCode)?;
    if frame > 2 {
        return Err(BioCoreError::UnsupportedParameter);
    }
    if sequence.is_empty() {
        return Err(BioCoreError::EmptySequence);
    }
    if sequence.len() > crate::sequence::MAX_INLINE_SEQUENCE {
        return Err(BioCoreError::SequenceTooLong);
    }
    let upper: Vec<u8> = sequence.iter().map(|b| b.to_ascii_uppercase()).collect();
    let frame_usize = usize::from(frame);
    if frame_usize >= upper.len() {
        return Err(BioCoreError::UnsupportedParameter);
    }
    let tail = &upper[frame_usize..];
    let trailing_bases = tail.len() % 3;
    let codons = tail.len() / 3;
    let mut warnings = Vec::new();
    if trailing_bases > 0 {
        warnings.push(format!(
            "{trailing_bases} trailing base(s) ignored (partial codon)"
        ));
    }
    let mut protein = String::with_capacity(codons);
    let mut internal_stops = 0usize;
    let mut ambiguous = 0usize;
    for chunk in tail.chunks(3).take(codons) {
        let ch = match translate_codon(chunk, table)? {
            Some(c) => c,
            None => {
                ambiguous += 1;
                protein.push('X');
                continue;
            }
        };
        if ch == '*' && protein.len() + 1 < codons {
            internal_stops += 1;
        }
        protein.push(ch);
    }
    if internal_stops > 0 {
        warnings.push(format!("{internal_stops} internal stop codon(s)"));
    }
    if ambiguous > 0 {
        warnings.push(format!("{ambiguous} ambiguous codon(s) rendered as X"));
    }
    Ok(TranslationResult {
        protein,
        genetic_code_id,
        frame,
        warnings,
        codons,
        trailing_bases,
    })
}

/// List the genetic codes this kernel actually implements.  No claims about
/// unimplemented tables are made.
pub fn implemented_genetic_codes() -> Vec<u32> {
    IMPLEMENTED_GENETIC_CODES.to_vec()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standard_code_golden() {
        // ATG AAA TAA CCC GGG TTT -> M K * P G F
        let r = translate_sequence(b"ATGAAATAACCCGGGTTT", 1, 0).unwrap();
        assert_eq!(r.protein, "MK*PGF");
        assert_eq!(r.codons, 6);
        assert_eq!(r.trailing_bases, 0);
    }

    #[test]
    fn all_64_codons_are_defined_for_all_implemented_tables() {
        let bases = b"ACGT";
        let mut seq = Vec::new();
        for &a in bases {
            for &b in bases {
                for &c in bases {
                    seq.extend_from_slice(&[a, b, c]);
                }
            }
        }
        for &code_id in IMPLEMENTED_GENETIC_CODES {
            let r = translate_sequence(&seq, code_id, 0).unwrap();
            assert_eq!(r.codons, 64);
            assert_eq!(r.protein.len(), 64);
            assert!(
                !r.protein.contains('X'),
                "unambiguous codons must all resolve for code {code_id}"
            );
        }
        let std_r = translate_sequence(&seq, 1, 0).unwrap();
        assert_eq!(std_r.protein.matches('*').count(), 3);
        assert_eq!(std_r.protein.matches('M').count(), 1);
    }

    #[test]
    fn mitochondrial_and_plastid_code_differences() {
        // Codons: AGA, AGG, ATA, TGA
        let probe = b"AGAAGGATATGA";
        assert_eq!(translate_sequence(probe, 1, 0).unwrap().protein, "RRI*");
        assert_eq!(translate_sequence(probe, 2, 0).unwrap().protein, "**MW");
        assert_eq!(translate_sequence(probe, 4, 0).unwrap().protein, "RRIW");
        assert_eq!(translate_sequence(probe, 5, 0).unwrap().protein, "SSMW");
        assert_eq!(translate_sequence(probe, 11, 0).unwrap().protein, "RRI*");
    }

    #[test]
    fn unimplemented_code_is_rejected() {
        assert_eq!(
            translate_sequence(b"ATG", 7, 0),
            Err(BioCoreError::UnknownGeneticCode)
        );
    }

    #[test]
    fn frame_and_partial_codon() {
        let r = translate_sequence(b"AATGAAA", 1, 1).unwrap();
        assert_eq!(r.protein, "MK");
        assert_eq!(r.trailing_bases, 0);
        assert_eq!(r.codons, 2);
    }

    #[test]
    fn partial_codon_is_reported() {
        let r = translate_sequence(b"ATGAAAA", 1, 0).unwrap();
        assert_eq!(r.protein, "MK");
        assert_eq!(r.trailing_bases, 1);
        assert!(r.warnings.iter().any(|w| w.contains("partial codon")));
    }

    #[test]
    fn internal_stop_is_flagged() {
        let r = translate_sequence(b"ATGTAACCC", 1, 0).unwrap();
        assert_eq!(r.protein, "M*P");
        assert!(r.warnings.iter().any(|w| w.contains("internal stop")));
    }
}
