"use client";

import { useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, X } from "lucide-react";

export type CustomGalleryEntry = { id: string; title: string; description: string; images: string[] };

export default function CustomGalleryCard({ entry }: { entry: CustomGalleryEntry }) {
  const [selected, setSelected] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const image = entry.images[selected] || entry.images[0];
  const changePhoto = (direction: number) => {
    setSelected((current) => (current + direction + entry.images.length) % entry.images.length);
  };

  return <article className="custom-gallery-card">
    <div className="custom-gallery-visual">
      <div className="custom-gallery-media">
        <button type="button" className="custom-gallery-main" onClick={() => dialog.current?.showModal()}
          aria-label={`View ${entry.title} photo ${selected + 1} larger`}>
          <img key={image} src={image} alt={`${entry.title}, view ${selected + 1}`} loading="lazy" />
          <span className="custom-gallery-expand"><Expand size={16} aria-hidden="true" /> View larger</span>
        </button>
        {entry.images.length > 1 && <>
          <span className="custom-gallery-count" aria-live="polite">{selected + 1} / {entry.images.length}</span>
          <button type="button" className="custom-gallery-arrow previous" onClick={() => changePhoto(-1)}
            aria-label={`Previous ${entry.title} photo`}><ChevronLeft size={21} /></button>
          <button type="button" className="custom-gallery-arrow next" onClick={() => changePhoto(1)}
            aria-label={`Next ${entry.title} photo`}><ChevronRight size={21} /></button>
        </>}
      </div>
      {entry.images.length > 1 && <div className="custom-gallery-thumbs" role="group" aria-label={`Choose a view of ${entry.title}`}>
        {entry.images.map((url, index) => <button type="button" key={`${url}-${index}`}
          className={index === selected ? "selected" : ""} aria-pressed={index === selected}
          aria-label={`Show ${entry.title} photo ${index + 1}`} onClick={() => setSelected(index)}>
          <img src={url} alt="" loading="lazy" /></button>)}
      </div>}
    </div>
    <div className="custom-gallery-copy"><span className="eyebrow">Made for someone special</span><h3>{entry.title}</h3>
      <p>{entry.description}</p><span className="custom-gallery-caption">A little idea, brought to life in yarn ♡</span></div>
    <dialog ref={dialog} className="custom-gallery-dialog" aria-label={`${entry.title} photos`}
      onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" && entry.images.length > 1) changePhoto(-1);
        if (event.key === "ArrowRight" && entry.images.length > 1) changePhoto(1);
      }}>
      <div className="custom-gallery-dialog-content">
        <div className="custom-gallery-dialog-top"><span>{entry.title} · {selected + 1} of {entry.images.length}</span>
          <button type="button" onClick={() => dialog.current?.close()} aria-label="Close photo viewer"><X size={22} /></button></div>
        <div className="custom-gallery-dialog-photo">
          {entry.images.length > 1 && <button type="button" onClick={() => changePhoto(-1)} aria-label="Previous photo"><ChevronLeft size={24} /></button>}
          <img src={image} alt={`${entry.title}, enlarged view ${selected + 1}`} />
          {entry.images.length > 1 && <button type="button" onClick={() => changePhoto(1)} aria-label="Next photo"><ChevronRight size={24} /></button>}
        </div>
      </div>
    </dialog>
  </article>;
}
