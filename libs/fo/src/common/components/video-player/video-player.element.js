import { VideoSource } from "../../services/video-source";

Element({
    selector: 'fo-video-player',
    templateUrl: './video-player.element.html',
    styleUrl: './video-player.element.scss',
    props: ['src', 'showError']
})
export class FoVideoPlayerElement {
    _src = null;
    constructor() {
        this.source = null;
        this.showError = false;
    }

    set src(value) {
        if (value === this._src) return;
        this._src = value;
        this.source = VideoSource.parse(value);
    }

    get src() {
        return this._src;
    }

    get kind() {
        return this.source ? this.source.kind : null;
    }
}
