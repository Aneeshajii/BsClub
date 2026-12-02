'use client';

import { useState, useEffect, useMemo } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  DrawFormat,
  DrawResult,
  extractTeamsFromRegistrations,
  formatSlotText,
  generateBadmintonDraw,
  getRecommendedPoolCount,
} from '@/lib/draws';

interface DrawsModalProps {
  isOpen: boolean;
  onClose: () => void;
  registrations: any[];
  activeMode: string;
}

export default function DrawsModal({
  isOpen,
  onClose,
  registrations,
  activeMode,
}: DrawsModalProps) {
  const isCombined = activeMode === 'COMBINED_TOURNAMENT';
  const [selectedCategory, setSelectedCategory] = useState<string>(
    isCombined ? 'ALL' : "Men's Doubles"
  );
  const [format, setFormat] = useState<DrawFormat>('POOLS_AND_KNOCKOUT');
  const [qualifiersPerPool, setQualifiersPerPool] = useState<1 | 2>(2);
  const [balanceByLevel, setBalanceByLevel] = useState<boolean>(true);
  const [draw, setDraw] = useState<DrawResult | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);

  useEffect(() => {
    setSelectedCategory(isCombined ? 'ALL' : "Men's Doubles");
  }, [isCombined]);

  const teams = useMemo(() => {
    return extractTeamsFromRegistrations(
      registrations,
      isCombined ? 'ALL' : selectedCategory
    );
  }, [registrations, isCombined, selectedCategory]);

  const [poolCount, setPoolCount] = useState<number>(() =>
    getRecommendedPoolCount(teams.length)
  );

  // Update recommended pool count whenever team list changes
  useEffect(() => {
    setPoolCount(getRecommendedPoolCount(teams.length));
  }, [teams.length]);

  const drawTitle = isCombined
    ? 'Combined Doubles Tournament Draw'
    : `${selectedCategory} Draw`;

  const handleGenerate = () => {
    if (teams.length < 2) {
      setDraw(null);
      return;
    }
    const result = generateBadmintonDraw({
      title: drawTitle,
      teams,
      format,
      poolCount,
      qualifiersPerPool,
      balanceByLevel,
    });
    setDraw(result);
  };

  // Auto-generate when modal opens or settings change
  useEffect(() => {
    if (isOpen && teams.length >= 2) {
      handleGenerate();
    } else if (isOpen) {
      setDraw(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, selectedCategory, format, poolCount, qualifiersPerPool, balanceByLevel, teams.length]);

  if (!isOpen) return null;

  const loadCroppedLogo = async (): Promise<{ dataUrl: string; ratio: number } | null> => {
    try {
      const logoImg = new Image();
      logoImg.src = '/pdf-logo.png';
      await new Promise((resolve, reject) => {
        logoImg.onload = resolve;
        logoImg.onerror = reject;
      });
      const canvas = document.createElement('canvas');
      canvas.width = logoImg.width;
      canvas.height = logoImg.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(logoImg, 0, 0);

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let top = 0;
      let bottom = canvas.height;
      for (let y = 0; y < canvas.height; y++) {
        let empty = true;
        for (let x = 0; x < canvas.width; x++) {
          if (imgData[(y * canvas.width + x) * 4 + 3] > 10) {
            empty = false;
            break;
          }
        }
        if (!empty) {
          top = Math.max(0, y - 5);
          break;
        }
      }
      for (let y = canvas.height - 1; y >= 0; y--) {
        let empty = true;
        for (let x = 0; x < canvas.width; x++) {
          if (imgData[(y * canvas.width + x) * 4 + 3] > 10) {
            empty = false;
            break;
          }
        }
        if (!empty) {
          bottom = Math.min(canvas.height, y + 5);
          break;
        }
      }

      const cropHeight = Math.max(1, bottom - top);
      const cropped = document.createElement('canvas');
      cropped.width = canvas.width;
      cropped.height = cropHeight;
      cropped
        .getContext('2d')
        ?.drawImage(canvas, 0, top, canvas.width, cropHeight, 0, 0, canvas.width, cropHeight);

      return {
        dataUrl: cropped.toDataURL('image/png'),
        ratio: cropped.height / cropped.width,
      };
    } catch {
      return null;
    }
  };

  const drawVisualBracketPage = (doc: jsPDF, currentDraw: DrawResult) => {
    const rounds = currentDraw.knockoutRounds;
    if (rounds.length === 0) return;

    // Landscape page for visual knockout bracket tree
    doc.addPage('a4', 'landscape');
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();

    doc.setFontSize(14);
    doc.setTextColor(45, 16, 85);
    doc.setFont('helvetica', 'bold');
    doc.text(`${currentDraw.title} — Knockout Bracket`, 14, 14);
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 116, 139);
    doc.text(`Total Teams: ${currentDraw.teamsCount}  |  Generated: ${currentDraw.generatedAt}`, 14, 20);

    const numRounds = rounds.length;
    const marginX = 12;
    const topY = 28;
    const usableW = pageW - marginX * 2;
    const usableH = pageH - topY - 12;

    const colGap = 10;
    const boxW = Math.min(62, (usableW - colGap * (numRounds - 1)) / numRounds);
    const totalTreeW = boxW * numRounds + colGap * (numRounds - 1);
    const startX = (pageW - totalTreeW) / 2;

    const firstRoundCount = rounds[0].length;
    const maxBoxH = Math.min(18, (usableH / Math.max(1, firstRoundCount)) - 3);
    const boxH = Math.max(8, maxBoxH);
    const fontSize = boxH >= 14 ? 7.5 : boxH >= 10 ? 6.5 : 5.5;

    // Track center Y of each match in each round so connectors align perfectly
    const matchCenters: number[][] = [];

    rounds.forEach((roundMatches, rIdx) => {
      const x = startX + rIdx * (boxW + colGap);
      const centers: number[] = [];

      // Column header
      doc.setFontSize(8.5);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(45, 16, 85);
      doc.text(roundMatches[0]?.roundName || `Round ${rIdx + 1}`, x + boxW / 2, topY - 2, {
        align: 'center',
      });

      roundMatches.forEach((m, mIdx) => {
        let centerY: number;
        if (rIdx === 0) {
          const slotH = usableH / roundMatches.length;
          centerY = topY + slotH * mIdx + slotH / 2;
        } else {
          const prevCenters = matchCenters[rIdx - 1];
          const topChildY = prevCenters[mIdx * 2] ?? topY + 20;
          const botChildY = prevCenters[mIdx * 2 + 1] ?? topChildY;
          centerY = (topChildY + botChildY) / 2;
        }
        centers.push(centerY);

        const y = centerY - boxH / 2;
        const halfH = boxH / 2;

        // Match box
        doc.setDrawColor(148, 163, 184);
        doc.setLineWidth(0.3);
        doc.setFillColor(m.isByeMatch ? 248 : 255, m.isByeMatch ? 250 : 255, m.isByeMatch ? 252 : 255);
        doc.rect(x, y, boxW, boxH, 'FD');

        // Middle divider between Team A and Team B
        doc.setDrawColor(203, 213, 225);
        doc.line(x, y + halfH, x + boxW, y + halfH);

        // Match number tag on top-left corner
        if (!m.isByeMatch && m.matchNo > 0) {
          doc.setFontSize(5.5);
          doc.setTextColor(124, 58, 237);
          doc.setFont('helvetica', 'bold');
          doc.text(`M${m.matchNo}`, x + 1, y - 0.8);
        }

        // Team labels
        doc.setFontSize(fontSize);
        doc.setFont('helvetica', 'normal');
        const truncate = (txt: string) => (txt.length > 26 ? txt.slice(0, 24) + '..' : txt);
        const textA = truncate(formatSlotText(m.teamA));
        const textB = truncate(formatSlotText(m.teamB));

        doc.setTextColor(m.teamA.type === 'BYE' ? 148 : 26, m.teamA.type === 'BYE' ? 163 : 32, m.teamA.type === 'BYE' ? 184 : 44);
        doc.text(textA, x + 2, y + halfH / 2 + fontSize * 0.13);

        doc.setTextColor(m.teamB.type === 'BYE' ? 148 : 26, m.teamB.type === 'BYE' ? 163 : 32, m.teamB.type === 'BYE' ? 184 : 44);
        doc.text(textB, x + 2, y + halfH + halfH / 2 + fontSize * 0.13);

        // Draw connectors from previous round to this match
        if (rIdx > 0) {
          const prevX = startX + (rIdx - 1) * (boxW + colGap) + boxW;
          const midX = prevX + colGap / 2;
          const prevCenters = matchCenters[rIdx - 1];
          const topYChild = prevCenters[mIdx * 2];
          const botYChild = prevCenters[mIdx * 2 + 1];

          doc.setDrawColor(100, 116, 139);
          doc.setLineWidth(0.35);
          if (topYChild !== undefined && botYChild !== undefined) {
            doc.line(prevX, topYChild, midX, topYChild);
            doc.line(prevX, botYChild, midX, botYChild);
            doc.line(midX, topYChild, midX, botYChild);
            doc.line(midX, centerY, x, centerY);
          }
        }
      });

      matchCenters.push(centers);
    });
  };

  const handleDownloadPDF = async () => {
    if (!draw) return;
    setExporting(true);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      let currentY = 12;

      const logo = await loadCroppedLogo();
      if (logo) {
        const width = 46;
        const height = width * logo.ratio;
        const x = (210 - width) / 2;
        doc.addImage(logo.dataUrl, 'PNG', x, 8, width, height);
        currentY = 8 + height + 6;
      }

      doc.setFontSize(16);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(45, 16, 85);
      doc.text(draw.title, 105, currentY, { align: 'center' });
      currentY += 6;

      doc.setFontSize(9.5);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      const formatLabel =
        draw.format === 'POOLS_AND_KNOCKOUT'
          ? 'Pools + Knockout'
          : draw.format === 'POOLS'
            ? 'Pools (Round Robin)'
            : 'Knockout Bracket';
      doc.text(
        `Format: ${formatLabel}  |  Total Teams: ${draw.teamsCount}  |  Generated: ${draw.generatedAt}`,
        105,
        currentY,
        { align: 'center' }
      );
      currentY += 10;

      // 1. Pools Overview
      if (draw.pools.length > 0) {
        doc.setFontSize(13);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(45, 16, 85);
        doc.text('1. POOLS & TEAM ASSIGNMENTS', 14, currentY);
        currentY += 5;

        for (const pool of draw.pools) {
          if (currentY > 255) {
            doc.addPage();
            currentY = 16;
          }

          doc.setFontSize(11);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(91, 33, 182);
          doc.text(`${pool.name} (${pool.teams.length} Teams)`, 14, currentY);

          autoTable(doc, {
            startY: currentY + 2,
            head: [['#', 'Reg ID', 'Team (Player 1 & Player 2)', 'Category', 'Level', 'Pts', 'Rank']],
            body: pool.teams.map((t, i) => [
              (i + 1).toString(),
              t.registrationId,
              t.label,
              t.category,
              t.level,
              '',
              '',
            ]),
            styles: { fontSize: 8.5, cellPadding: 2.2 },
            headStyles: { fillColor: [45, 16, 85], textColor: 255 },
            columnStyles: {
              0: { cellWidth: 10, halign: 'center' },
              1: { cellWidth: 22 },
              5: { cellWidth: 14 },
              6: { cellWidth: 14 },
            },
          });

          currentY = (doc as any).lastAutoTable.finalY + 8;
        }

        // 2. Pool Match Schedule
        doc.addPage();
        currentY = 16;
        doc.setFontSize(13);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(45, 16, 85);
        doc.text('2. POOL STAGE MATCH SCHEDULE', 14, currentY);
        currentY += 6;

        for (const pool of draw.pools) {
          if (pool.matches.length === 0) continue;
          if (currentY > 250) {
            doc.addPage();
            currentY = 16;
          }

          doc.setFontSize(11);
          doc.setFont('helvetica', 'bold');
          doc.setTextColor(91, 33, 182);
          doc.text(`${pool.name} Matches`, 14, currentY);

          autoTable(doc, {
            startY: currentY + 2,
            head: [['Match', 'Rd', 'Team A', 'vs', 'Team B', 'Score', 'Winner']],
            body: pool.matches.map((m) => [
              `M${m.matchNo}`,
              `R${m.round}`,
              m.teamA.label,
              'vs',
              m.teamB.label,
              '',
              '',
            ]),
            styles: { fontSize: 8.5, cellPadding: 2.4 },
            headStyles: { fillColor: [45, 16, 85], textColor: 255 },
            columnStyles: {
              0: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
              1: { cellWidth: 10, halign: 'center' },
              3: { cellWidth: 9, halign: 'center' },
              5: { cellWidth: 24 },
              6: { cellWidth: 32 },
            },
          });

          currentY = (doc as any).lastAutoTable.finalY + 8;
        }
      }

      // 3. Knockout Stage Match Sheet + Visual Bracket Page
      if (draw.knockoutRounds.length > 0) {
        if (draw.pools.length > 0) {
          doc.addPage();
          currentY = 16;
        }

        const sectionPrefix = draw.pools.length > 0 ? '3. ' : '';
        doc.setFontSize(13);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(45, 16, 85);
        doc.text(`${sectionPrefix}KNOCKOUT STAGE MATCHES`, 14, currentY);
        currentY += 6;

        const koRows: string[][] = [];
        draw.knockoutRounds.forEach((round) => {
          round.forEach((m) => {
            koRows.push([
              m.isByeMatch ? 'BYE' : `M${m.matchNo}`,
              m.roundName,
              formatSlotText(m.teamA),
              'vs',
              formatSlotText(m.teamB),
              m.isByeMatch ? 'Auto-Advance' : '',
              '',
            ]);
          });
        });

        autoTable(doc, {
          startY: currentY,
          head: [['Match', 'Round', 'Team A', 'vs', 'Team B', 'Score', 'Winner']],
          body: koRows,
          styles: { fontSize: 8.5, cellPadding: 2.4 },
          headStyles: { fillColor: [45, 16, 85], textColor: 255 },
          columnStyles: {
            0: { cellWidth: 15, halign: 'center', fontStyle: 'bold' },
            1: { cellWidth: 26 },
            3: { cellWidth: 9, halign: 'center' },
            5: { cellWidth: 24 },
            6: { cellWidth: 30 },
          },
        });

        // Visual landscape bracket tree for wall printing
        if (draw.knockoutRounds[0].length <= 32) {
          drawVisualBracketPage(doc, draw);
        }
      }

      const safeFilename = draw.title.replace(/[^a-zA-Z0-9]+/g, '_') + '.pdf';
      doc.save(safeFilename);
    } finally {
      setExporting(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      onClick={onClose}
      style={{ zIndex: 1000, padding: '1rem', overflowY: 'auto' }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'white',
          color: '#1a202c',
          borderRadius: '14px',
          width: '100%',
          maxWidth: '1050px',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.35)',
        }}
      >
        {/* Header */}
        <div
          style={{
            background: '#2d1055',
            color: 'white',
            padding: '1.25rem 1.5rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '1.35rem' }}>Badminton Pools & Draws Generator</h3>
            <small style={{ color: '#e9d8fd' }}>
              {isCombined
                ? `Combined Tournament — ${teams.length} Teams Registered`
                : `${selectedCategory} — ${teams.length} Teams Registered`}
            </small>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.15)',
              color: 'white',
              border: '1px solid rgba(255,255,255,0.4)',
              borderRadius: '6px',
              padding: '0.45rem 0.9rem',
              cursor: 'pointer',
              fontWeight: 700,
            }}
          >
            Close
          </button>
        </div>

        {/* Controls Bar */}
        <div
          style={{
            padding: '1.25rem 1.5rem',
            background: '#f7fafc',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '1rem',
            alignItems: 'flex-end',
          }}
        >
          {!isCombined && (
            <div style={{ minWidth: '170px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.35rem', color: '#4a5568' }}>
                Category
              </label>
              <select
                className="form-control admin-input"
                style={{ padding: '0.55rem 0.75rem', fontSize: '0.9rem' }}
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
              >
                <option value="Men's Doubles">Men&apos;s Doubles</option>
                <option value="Women's Doubles">Women&apos;s Doubles</option>
                <option value="Mixed Doubles">Mixed Doubles</option>
              </select>
            </div>
          )}

          <div style={{ minWidth: '190px' }}>
            <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.35rem', color: '#4a5568' }}>
              Draw Format
            </label>
            <select
              className="form-control admin-input"
              style={{ padding: '0.55rem 0.75rem', fontSize: '0.9rem' }}
              value={format}
              onChange={(e) => setFormat(e.target.value as DrawFormat)}
            >
              <option value="POOLS_AND_KNOCKOUT">Pools + Knockout</option>
              <option value="POOLS">Pools Only (Round Robin)</option>
              <option value="KNOCKOUT">Knockout Bracket Only</option>
            </select>
          </div>

          {format !== 'KNOCKOUT' && (
            <div style={{ width: '120px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.35rem', color: '#4a5568' }}>
                No. of Pools
              </label>
              <input
                type="number"
                min={1}
                max={Math.max(1, Math.floor(teams.length / 2))}
                className="form-control admin-input"
                style={{ padding: '0.55rem 0.75rem', fontSize: '0.9rem' }}
                value={poolCount}
                onChange={(e) => setPoolCount(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </div>
          )}

          {format === 'POOLS_AND_KNOCKOUT' && (
            <div style={{ minWidth: '140px' }}>
              <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 700, marginBottom: '0.35rem', color: '#4a5568' }}>
                Qualifiers / Pool
              </label>
              <select
                className="form-control admin-input"
                style={{ padding: '0.55rem 0.75rem', fontSize: '0.9rem' }}
                value={qualifiersPerPool}
                onChange={(e) => setQualifiersPerPool(Number(e.target.value) as 1 | 2)}
              >
                <option value={2}>Top 2 Teams</option>
                <option value={1}>Top 1 Team</option>
              </select>
            </div>
          )}

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.5rem',
              padding: '0.6rem 0.75rem',
              background: 'white',
              border: '1px solid #cbd5e0',
              borderRadius: '8px',
              cursor: 'pointer',
              fontSize: '0.85rem',
              fontWeight: 600,
              color: '#2d3748',
            }}
          >
            <input
              type="checkbox"
              checked={balanceByLevel}
              onChange={(e) => setBalanceByLevel(e.target.checked)}
              style={{ width: '16px', height: '16px' }}
            />
            Balance by Skill Level
          </label>

          <div style={{ display: 'flex', gap: '0.6rem', marginLeft: 'auto' }}>
            <button
              onClick={handleGenerate}
              disabled={teams.length < 2}
              style={{
                padding: '0.65rem 1.1rem',
                background: '#edf2f7',
                color: '#2d1055',
                border: '1px solid #cbd5e0',
                borderRadius: '8px',
                cursor: teams.length < 2 ? 'not-allowed' : 'pointer',
                fontWeight: 700,
                fontSize: '0.9rem',
              }}
            >
              Shuffle Draw
            </button>
            <button
              onClick={handleDownloadPDF}
              disabled={!draw || exporting}
              style={{
                padding: '0.65rem 1.25rem',
                background: '#2d1055',
                color: 'white',
                border: 'none',
                borderRadius: '8px',
                cursor: !draw || exporting ? 'not-allowed' : 'pointer',
                fontWeight: 700,
                fontSize: '0.9rem',
                opacity: !draw || exporting ? 0.6 : 1,
              }}
            >
              {exporting ? 'Generating PDF...' : 'Download Draws PDF'}
            </button>
          </div>
        </div>

        {/* Preview Body */}
        <div style={{ padding: '1.5rem', overflowY: 'auto', flex: 1 }}>
          {teams.length < 2 ? (
            <div style={{ textAlign: 'center', padding: '3rem 1rem', color: '#718096' }}>
              <p style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: '0.5rem' }}>
                Not enough teams to generate a draw yet.
              </p>
              <p style={{ fontSize: '0.9rem' }}>
                At least 2 registered teams are required (currently {teams.length}).
              </p>
            </div>
          ) : !draw ? null : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
              {/* Pools Preview */}
              {draw.pools.length > 0 && (
                <div>
                  <h4 style={{ marginBottom: '1rem', color: '#2d1055', fontSize: '1.15rem' }}>
                    Pools ({draw.pools.length})
                  </h4>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                      gap: '1rem',
                    }}
                  >
                    {draw.pools.map((pool) => (
                      <div
                        key={pool.name}
                        style={{
                          border: '1px solid #e2e8f0',
                          borderRadius: '10px',
                          overflow: 'hidden',
                          background: 'white',
                        }}
                      >
                        <div
                          style={{
                            background: '#553c9a',
                            color: 'white',
                            padding: '0.6rem 1rem',
                            fontWeight: 700,
                            display: 'flex',
                            justifyContent: 'space-between',
                          }}
                        >
                          <span>{pool.name}</span>
                          <span style={{ fontSize: '0.8rem', opacity: 0.9 }}>
                            {pool.teams.length} Teams · {pool.matches.length} Matches
                          </span>
                        </div>
                        <div style={{ padding: '0.75rem 1rem' }}>
                          {pool.teams.map((t, idx) => (
                            <div
                              key={t.id}
                              style={{
                                padding: '0.45rem 0',
                                borderBottom:
                                  idx < pool.teams.length - 1 ? '1px solid #edf2f7' : 'none',
                                display: 'flex',
                                justifyContent: 'space-between',
                                alignItems: 'center',
                                gap: '0.5rem',
                                fontSize: '0.9rem',
                              }}
                            >
                              <div>
                                <strong>{idx + 1}.</strong> {t.label}
                                <div style={{ fontSize: '0.75rem', color: '#718096' }}>
                                  {t.registrationId} · {t.category}
                                </div>
                              </div>
                              <span
                                style={{
                                  fontSize: '0.72rem',
                                  padding: '0.15rem 0.45rem',
                                  borderRadius: '999px',
                                  background: '#edf2f7',
                                  color: '#4a5568',
                                  fontWeight: 600,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {t.level}
                              </span>
                            </div>
                          ))}
                        </div>

                        {pool.matches.length > 0 && (
                          <div
                            style={{
                              background: '#f8fafc',
                              padding: '0.65rem 1rem',
                              borderTop: '1px solid #e2e8f0',
                              fontSize: '0.8rem',
                            }}
                          >
                            <div style={{ fontWeight: 700, color: '#4a5568', marginBottom: '0.35rem' }}>
                              Pool Matches:
                            </div>
                            {pool.matches.map((m) => (
                              <div key={m.matchNo} style={{ padding: '0.2rem 0', color: '#2d3748' }}>
                                <strong style={{ color: '#553c9a' }}>M{m.matchNo}:</strong>{' '}
                                {m.teamA.label} <span style={{ color: '#a0aec0' }}>vs</span>{' '}
                                {m.teamB.label}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Knockout Bracket Preview */}
              {draw.knockoutRounds.length > 0 && (
                <div>
                  <h4 style={{ marginBottom: '1rem', color: '#2d1055', fontSize: '1.15rem' }}>
                    Knockout Bracket
                  </h4>
                  <div style={{ overflowX: 'auto', paddingBottom: '0.5rem' }}>
                    <div style={{ display: 'flex', gap: '1.25rem', minWidth: 'max-content' }}>
                      {draw.knockoutRounds.map((round, rIdx) => (
                        <div
                          key={rIdx}
                          style={{
                            width: '240px',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '0.75rem',
                          }}
                        >
                          <div
                            style={{
                              background: '#2d1055',
                              color: 'white',
                              padding: '0.45rem 0.75rem',
                              borderRadius: '6px',
                              fontWeight: 700,
                              fontSize: '0.85rem',
                              textAlign: 'center',
                            }}
                          >
                            {round[0]?.roundName}
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'space-around',
                              flex: 1,
                              gap: '0.75rem',
                            }}
                          >
                            {round.map((m, mIdx) => (
                              <div
                                key={`${rIdx}-${mIdx}`}
                                style={{
                                  border: '1px solid #cbd5e0',
                                  borderRadius: '8px',
                                  overflow: 'hidden',
                                  background: m.isByeMatch ? '#f8fafc' : 'white',
                                  fontSize: '0.82rem',
                                }}
                              >
                                <div
                                  style={{
                                    background: m.isByeMatch ? '#edf2f7' : '#faf5ff',
                                    color: '#553c9a',
                                    padding: '0.2rem 0.6rem',
                                    fontSize: '0.72rem',
                                    fontWeight: 700,
                                    borderBottom: '1px solid #e2e8f0',
                                  }}
                                >
                                  {m.isByeMatch ? 'BYE (Auto-Advance)' : `Match ${m.matchNo}`}
                                </div>
                                <div
                                  style={{
                                    padding: '0.45rem 0.6rem',
                                    borderBottom: '1px solid #edf2f7',
                                    color: m.teamA.type === 'BYE' ? '#a0aec0' : '#1a202c',
                                    fontWeight: m.teamA.type === 'TEAM' ? 600 : 500,
                                  }}
                                >
                                  {formatSlotText(m.teamA)}
                                </div>
                                <div
                                  style={{
                                    padding: '0.45rem 0.6rem',
                                    color: m.teamB.type === 'BYE' ? '#a0aec0' : '#1a202c',
                                    fontWeight: m.teamB.type === 'TEAM' ? 600 : 500,
                                  }}
                                >
                                  {formatSlotText(m.teamB)}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
